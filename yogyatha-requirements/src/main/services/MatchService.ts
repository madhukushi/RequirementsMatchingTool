import { existsSync } from 'node:fs';
import { z } from 'zod';
import { parseCoordinates } from '../../shared/gps';
import { findExactOption, normaliseText } from '../../shared/matching';
import type { MatchCard, MatchesView, MatchSummary, NeedLine } from '../../shared/matches';
import {
  buildNeeds,
  compareEvaluations,
  evaluate,
  isListed,
  listText,
  matchLimit,
  parseSize,
  type Needs,
  type NeedsInput,
} from '../../shared/matchRules';
import { formatPrice, isPriceValue, type PriceValue } from '../../shared/price';
import { featuresIn, type Facing, type PropertyRow, type StoredProperty } from '../../shared/properties';
import { priceKeyByParty, propertyKind, requirementSummary, type LabelOf } from '../../shared/summary';
import type { ListOptionRecord, Requirement } from '../../shared/types';
import type { MatchRun } from '../storage/LocalCache';
import type { CallNotesService } from './CallNotesService';
import { nowIso, type ServiceContext } from './context';
import { ServiceError } from './errors';
import type { ListsService } from './ListsService';
import type { RequirementsService } from './RequirementsService';

export const requirementIdSchema = z.object({ requirementId: z.string().min(1) });
export const markWrongSchema = z.object({
  requirementId: z.string().min(1),
  targetId: z.string().min(1),
  wrong: z.boolean(),
});
export const planVisitSchema = z.object({ requirementId: z.string().min(1), targetId: z.string().min(1) });
export const openFileSchema = z.object({ propertyId: z.string().min(1) });
export type MarkWrongInput = z.infer<typeof markWrongSchema>;
export type PlanVisitInput = z.infer<typeof planVisitSchema>;

export interface PlannedVisit {
  requirementId: string;
  /** False when the requirement was already at Site visit or further along, so only the note was added. */
  stageMoved: boolean;
}

const head = (text: string): string => text.split(',')[0]?.trim() ?? '';
const text = (r: Requirement, key: string): string =>
  typeof r.data[key] === 'string' ? (r.data[key] as string) : '';
const number = (r: Requirement, key: string): number | undefined =>
  typeof r.data[key] === 'number' ? (r.data[key] as number) : undefined;

const facingOf = (details: string): Facing | undefined =>
  (/\b(east|west|north|south)[\s-]*facing\b/i.exec(details)?.[1]?.toLowerCase() as Facing | undefined) ??
  undefined;

/**
 * Matching (docs/05 section 5). A buyer is matched with the properties found in files. A seller or builder is matched
 * the other way round, against every open buyer. Results are saved on this PC so the screen opens at once, and
 * rebuilt when the record, the property rows or the buyers change, or when someone presses Check again.
 */
export class MatchService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly lists: ListsService,
    private readonly requirements: RequirementsService,
    private readonly callNotes: CallNotesService,
  ) {}

  /** The saved matches, rebuilt first when they are out of date. */
  view(input: unknown): MatchesView {
    const { requirement } = this.target(input);
    const run = this.ctx.cache.getMatchRun(requirement.id);
    const fresh =
      run &&
      run.requirementStamp === this.requirementStamp(requirement) &&
      run.propertiesStamp === this.stamp(requirement);
    return fresh ? this.assemble(requirement, run) : this.rebuild(requirement);
  }

  /** "Check again": runs the rules now and saves the result. */
  check(input: unknown): MatchesView {
    return this.rebuild(this.target(input).requirement);
  }

  /** How many matches there are, for the strip on the forms. */
  summary(input: unknown): MatchSummary {
    const v = this.view(input);
    return { count: v.cards.length, checked: v.checked };
  }

  /** Hides a match the person says is wrong, or shows it again. Hidden matches stay out of later runs. */
  markWrong(input: unknown): MatchesView {
    const parsed = markWrongSchema.safeParse(input);
    if (!parsed.success) throw new ServiceError('VALIDATION', 'Choose a match.');
    const { requirement } = this.target({ requirementId: parsed.data.requirementId });
    this.ctx.session.requireUser();
    this.view({ requirementId: requirement.id });
    const found = this.ctx.cache.setMatchWrong(requirement.id, parsed.data.targetId, parsed.data.wrong);
    if (!found) throw new ServiceError('NOT_FOUND', 'This match is no longer listed.');
    // A match that comes back may have been saved before the files changed, so look at it again.
    return parsed.data.wrong ? this.view({ requirementId: requirement.id }) : this.rebuild(requirement);
  }

  /** Shows every match that was marked wrong for this record, then runs the rules again. */
  showHidden(input: unknown): MatchesView {
    const { requirement } = this.target(input);
    this.ctx.cache.clearWrong(requirement.id);
    return this.rebuild(requirement);
  }

  /**
   * Plan site visit: adds a call note to the buyer and moves them to Site visit. When the buyer is already at or past
   * Site visit the stage stays where it is. The screen asks first.
   */
  planSiteVisit(input: unknown): PlannedVisit {
    this.ctx.session.requireUser();
    const parsed = planVisitSchema.safeParse(input);
    if (!parsed.success) throw new ServiceError('VALIDATION', 'Choose a match.');
    const { requirement: viewed } = this.target({ requirementId: parsed.data.requirementId });

    let buyer: Requirement;
    let subject: string;
    if (viewed.party === 'buyer') {
      buyer = viewed;
      const property = this.ctx.cache.getProperty(parsed.data.targetId);
      const card = this.ctx.cache.getMatches(viewed.id).find((c) => c.targetId === parsed.data.targetId);
      if (!property && !card) throw new ServiceError('NOT_FOUND', 'This match is no longer listed.');
      subject = property?.title ?? card?.title ?? '';
    } else {
      const other = this.ctx.cache.get('requirements', parsed.data.targetId);
      if (!other || other.deletedAt || other.party !== 'buyer') {
        throw new ServiceError('NOT_FOUND', 'This requirement no longer exists.');
      }
      buyer = other;
      subject = viewed.name;
    }

    const stages = this.lists.options('stages');
    const visit = stages.find(
      (s) =>
        normaliseText(`${s.value}`).includes('sitevisit') || normaliseText(s.label).includes('sitevisit'),
    );
    const current = stages.find((s) => s.value === buyer.stage);
    const moves = !!visit && (!current || visit.position > current.position);

    this.callNotes.add({
      requirementId: buyer.id,
      callWith: 'buyer',
      body: `Site visit planned for ${subject}.`,
    });
    if (visit && moves) this.requirements.moveStage({ id: buyer.id, stage: visit.value });
    return { requirementId: buyer.id, stageMoved: moves };
  }

  /**
   * The path of a property's file, for the main process to open. The screen only names the property, never a path.
   * A file on another computer cannot be opened from here.
   */
  fileToOpen(input: unknown): string {
    this.ctx.session.requireUser();
    const parsed = openFileSchema.safeParse(input);
    if (!parsed.success) throw new ServiceError('VALIDATION', 'Choose a file.');
    const property = this.ctx.cache.getProperty(parsed.data.propertyId);
    if (!property) throw new ServiceError('NOT_FOUND', 'This file is no longer in the list.');
    if (property.source.computerId !== this.ctx.computerId) {
      throw new ServiceError(
        'VALIDATION',
        `This file is on ${property.source.computerName}, not on this computer.`,
      );
    }
    if (!property.path || !existsSync(property.path)) {
      throw new ServiceError('NOT_FOUND', 'This file is not on this computer any more.');
    }
    return property.path;
  }

  /** Records read as properties, so Ask AI can check them with the same rules as a row from a file. */
  asProperties(records: readonly Requirement[]): { r: Requirement; p: PropertyRow }[] {
    const area = this.areaKeyOf(this.lists.options('areas'));
    return records.map((r) => ({ r, p: this.propertyOf(r, area) }));
  }

  /** The open buyers that fit any of these properties, best first. One line per buyer, with the property that fits best. */
  buyersFor(
    propertyIds: readonly string[],
  ): { buyer: Requirement; title: string; met: number; total: number }[] {
    this.ctx.session.requireUser();
    const now = this.ctx.clock();
    const area = this.areaKeyOf(this.lists.options('areas'));
    const properties = propertyIds
      .map((id) => this.ctx.cache.getProperty(id))
      .filter((p) => p !== null)
      .map((p) => ({ p, key: area(p.locationText)?.key }));
    const ranked: { e: NonNullable<ReturnType<typeof evaluate>>; title: string; buyer: Requirement }[] = [];
    for (const buyer of this.openBuyers()) {
      if (buyer.deletedAt) continue;
      const needs = buildNeeds(this.needsInput(buyer, area), now);
      const wrong = this.ctx.cache.wrongTargets(buyer.id);
      const best = properties
        .filter(({ p }) => !wrong.has(p.id))
        .map(({ p, key }) => ({ e: evaluate(needs, p, key, now), title: p.title, buyer }))
        .filter((x): x is (typeof ranked)[number] => x.e !== null && isListed(x.e))
        .sort(compareEvaluations)[0];
      if (best) ranked.push(best);
    }
    return ranked
      .sort(compareEvaluations)
      .map(({ e, title, buyer }) => ({ buyer, title, met: e.met, total: e.total }));
  }

  // ---- building the matches ----

  private target(input: unknown): { requirement: Requirement } {
    this.ctx.session.requireUser();
    const parsed = requirementIdSchema.safeParse(input);
    if (!parsed.success) throw new ServiceError('VALIDATION', 'Choose a requirement.');
    const requirement = this.ctx.cache.get('requirements', parsed.data.requirementId);
    if (!requirement || requirement.deletedAt) {
      throw new ServiceError('NOT_FOUND', 'This requirement no longer exists.');
    }
    return { requirement };
  }

  private requirementStamp(r: Requirement): string {
    return `${r.version}:${r.updatedAt}`;
  }

  /** What the saved matches were built from. When it changes, they are out of date. */
  private stamp(requirement: Requirement): string {
    if (requirement.party === 'buyer') return this.ctx.cache.propertiesStamp();
    const buyers = this.openBuyers();
    const newest = buyers.reduce((latest, b) => (b.updatedAt > latest ? b.updatedAt : latest), '');
    return `${buyers.length}:${newest}`;
  }

  private openBuyers(): Requirement[] {
    return this.ctx.cache
      .list('requirements', { unordered: true })
      .filter((r) => r.party === 'buyer' && r.waitingOn !== 'none');
  }

  private labelOf(): LabelOf {
    const options = new Map<string, string>();
    for (const o of this.ctx.cache.list('listOptions', { unordered: true })) {
      if (!o.deletedAt) options.set(`${o.listKey}:${o.value}`, o.label);
    }
    return (listKey, value) => options.get(`${listKey}:${value}`) ?? value;
  }

  /** The Areas list value for a record or a file row, or the typed place name when the list does not know it. */
  private areaKeyOf(areas: readonly ListOptionRecord[]) {
    return (place: string, id?: string): { key: string; label: string } | undefined => {
      const byId = id ? areas.find((o) => o.id === id) : undefined;
      const option = byId ?? (place ? findExactOption(areas, place) : undefined);
      if (option) return { key: option.value, label: head(option.label) };
      const typed = head(place);
      return typed ? { key: normaliseText(typed), label: typed } : undefined;
    };
  }

  private needsInput(
    r: Requirement,
    area: (p: string, id?: string) => { key: string; label: string } | undefined,
  ): NeedsInput {
    const where = area(r.locationText, r.locationId);
    return {
      propertyType: text(r, 'propertyType'),
      size: text(r, 'size'),
      budget: r.data['budget'],
      details: text(r, 'details'),
      ...(where ? { area: where } : {}),
      gps: parseCoordinates(r.gpsUrl),
    };
  }

  private rebuild(requirement: Requirement): MatchesView {
    const now = this.ctx.clock();
    const area = this.areaKeyOf(this.lists.options('areas'));
    const labelOf = this.labelOf();
    const wrong = this.ctx.cache.wrongTargets(requirement.id);

    const ranked: { e: NonNullable<ReturnType<typeof evaluate>>; title: string; card: MatchCard }[] = [];
    let checked: number;
    let needLines: NeedLine[];

    if (requirement.party === 'buyer') {
      const needs = buildNeeds(this.needsInput(requirement, area), now);
      needLines = this.buyerLines(requirement, needs, labelOf);
      const properties = this.ctx.cache.listProperties();
      checked = properties.length;
      for (const p of properties) {
        if (wrong.has(p.id)) continue;
        const e = evaluate(needs, p, area(p.locationText)?.key, now);
        if (!e || !isListed(e)) continue;
        ranked.push({ e, title: p.title, card: this.propertyCard(p, e) });
      }
    } else {
      const property = this.propertyOf(requirement, area);
      needLines = this.propertyLines(requirement, labelOf);
      const where = area(requirement.locationText, requirement.locationId);
      const buyers = this.openBuyers().filter((b) => b.id !== requirement.id);
      checked = buyers.length;
      for (const buyer of buyers) {
        if (wrong.has(buyer.id)) continue;
        const needs = buildNeeds(this.needsInput(buyer, area), now);
        const e = evaluate(needs, property, where?.key, now);
        if (!e || !isListed(e)) continue;
        ranked.push({ e, title: buyer.name, card: this.buyerCard(buyer, e, labelOf) });
      }
    }

    ranked.sort(compareEvaluations);
    const cards = ranked.slice(0, matchLimit).map((x) => x.card);
    const run: MatchRun = {
      requirementId: requirement.id,
      checkedAt: nowIso(this.ctx),
      requirementStamp: this.requirementStamp(requirement),
      propertiesStamp: this.stamp(requirement),
      checked,
      needLines,
    };
    this.ctx.cache.saveMatches(run, cards);
    return this.assemble(requirement, run);
  }

  private assemble(requirement: Requirement, run: MatchRun): MatchesView {
    return {
      requirementId: requirement.id,
      party: requirement.party,
      name: requirement.name,
      needLines: run.needLines,
      cards: this.ctx.cache.getMatches(requirement.id),
      checkedAt: run.checkedAt,
      checked: run.checked,
      hidden: this.ctx.cache.wrongTargets(requirement.id).size,
    };
  }

  // ---- cards and the "what they need" lines ----

  private propertyCard(p: StoredProperty, e: NonNullable<ReturnType<typeof evaluate>>): MatchCard {
    const price =
      p.priceMin === undefined || p.priceMax === undefined
        ? ''
        : formatPrice({ min: p.priceMin, max: p.priceMax });
    const size = p.sizeSqft ? `${p.sizeSqft.toLocaleString('en-IN')} sq ft` : '';
    // The card is built field by field, so the file path stays in the main process.
    return {
      targetId: p.id,
      kind: 'property',
      title: p.title,
      line: [price, size, head(p.locationText)].filter(Boolean).join(', '),
      needs: e.needs,
      met: e.met,
      total: e.total,
      source: p.source,
    };
  }

  private buyerCard(
    buyer: Requirement,
    e: NonNullable<ReturnType<typeof evaluate>>,
    labelOf: LabelOf,
  ): MatchCard {
    return {
      targetId: buyer.id,
      kind: 'requirement',
      title: buyer.name,
      line: [requirementSummary(buyer, labelOf), head(buyer.locationText)].filter(Boolean).join(', '),
      needs: e.needs,
      met: e.met,
      total: e.total,
      party: buyer.party,
    };
  }

  private buyerLines(r: Requirement, needs: Needs, labelOf: LabelOf): NeedLine[] {
    const lines: NeedLine[] = [];
    const kind = propertyKind(r, labelOf);
    if (kind) lines.push({ key: 'property', value: kind });
    if (needs.budget) lines.push({ key: 'budget', value: formatPrice(needs.budget) });
    if (needs.area) {
      const within = needs.area.radiusStated ? `, within ${needs.area.radiusKm} km` : '';
      lines.push({ key: 'area', value: `${needs.area.label}${within}` });
    }
    if (needs.mustHave.length > 0) lines.push({ key: 'mustHave', value: listText(needs.mustHave) });
    if (needs.prefers.length > 0) lines.push({ key: 'prefers', value: listText(needs.prefers) });
    if (needs.moveIn) lines.push({ key: 'moveIn', value: needs.moveIn.label });
    return lines;
  }

  /** The seller's or builder's own property, shown at the left of their matches. */
  private propertyLines(r: Requirement, labelOf: LabelOf): NeedLine[] {
    const lines: NeedLine[] = [];
    const kind = propertyKind(r, labelOf);
    if (kind) lines.push({ key: 'property', value: kind });
    const price = r.data[priceKeyByParty[r.party]];
    if (isPriceValue(price)) {
      lines.push({ key: r.party === 'seller' ? 'askingPrice' : 'priceRange', value: formatPrice(price) });
    }
    if (r.locationText) lines.push({ key: 'area', value: head(r.locationText) });
    const built = number(r, 'builtUpArea') ?? number(r, 'landArea');
    if (built) lines.push({ key: 'builtUp', value: `${built.toLocaleString('en-IN')} sq ft` });
    return lines;
  }

  /** A seller's or builder's record read as a property, so the same rules can check each buyer against it. */
  private propertyOf(r: Requirement, area: ReturnType<MatchService['areaKeyOf']>): PropertyRow {
    const size = parseSize(text(r, 'size'));
    const details = text(r, 'details');
    const price = r.data[priceKeyByParty[r.party]] as unknown;
    const range: PriceValue | undefined = isPriceValue(price) ? price : undefined;
    const coords = parseCoordinates(r.gpsUrl);
    const facing = facingOf(details);
    const sqft = number(r, 'builtUpArea') ?? number(r, 'landArea');
    const where = area(r.locationText, r.locationId);
    return {
      id: r.id,
      title: r.name,
      propertyType: text(r, 'propertyType'),
      locationText: where?.label ?? '',
      ...(range ? { priceMin: range.min, priceMax: range.max } : {}),
      ...(sqft ? { sizeSqft: sqft } : {}),
      ...(size?.kind === 'bhk' ? { bedrooms: size.n } : {}),
      ...(size?.kind === 'ground' ? { grounds: size.n } : {}),
      ...(facing ? { facing } : {}),
      ...(details ? { features: featuresIn(details) } : {}),
      ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
      source: {
        fileType: 'XLSX',
        fileName: '',
        locator: '',
        computerId: this.ctx.computerId,
        computerName: '',
      },
    };
  }
}

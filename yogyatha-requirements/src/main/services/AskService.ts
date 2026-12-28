import { existsSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import {
  maxQuestionLength,
  maxTableRows,
  type AiDownload,
  type AiStatus,
  type AskAnswer,
  type AskColumn,
  type AskFound,
  type AskKind,
  type AskSource,
  type AskSuggestion,
  type AskTable,
} from '../../shared/ask';
import { fitsQuestion, readQuestion, unsupportedNumbers, type AskQuery } from '../../shared/askQuestion';
import { normaliseText } from '../../shared/matching';
import { formatPrice } from '../../shared/price';
import type { PropertyRow, StoredProperty } from '../../shared/properties';
import { stripContacts } from '../../shared/sanitize';
import { requirementSummary, type LabelOf } from '../../shared/summary';
import type { ComputerInfo, Requirement } from '../../shared/types';
import { AiUnavailableError, type AiProvider } from '../ai/AiProvider';
import { answerPrompt, answerSchema, maxPromptCharacters, maxSnippets, replyPrompt } from '../ai/prompts';
import { writeAudit } from './audit';
import type { ServiceContext } from './context';
import { ServiceError } from './errors';
import type { ListsService } from './ListsService';
import type { MatchService } from './MatchService';

export const questionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, 'Type a question.')
    .max(maxQuestionLength, `Keep the question under ${maxQuestionLength} letters.`),
});
export const answerIdSchema = z.string().min(1);
export const openSourceSchema = z.object({ answerId: z.string().min(1), sourceId: z.string().min(1) });

const replySchema = z.object({ answer: z.string().trim().min(1), sources: z.array(z.string()) });

const onlineWithinMs = 10 * 60_000;
const dayMs = 86_400_000;
const keptAnswers = 20;
const maxPeople = 5;

const head = (text: string): string => text.split(',')[0]?.trim() ?? '';
const shortDay = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** One source with what stays in the main process: the text for the AI and the path of the file. */
interface Evidence {
  source: AskSource;
  text: string;
  path?: string;
}

interface Kept {
  found: AskFound;
  evidence: Evidence[];
  /** Rows of properties in the table, for "Match with buyers". */
  propertyIds: string[];
}

interface Options {
  /** How long the AI may take for one try. */
  timeoutMs?: number;
}

/**
 * Ask AI (docs/05 section 4, docs/07 section N). `find` answers at once from the records, the property rows and the
 * files on this computer. `explain` then asks the AI for a sentence about what was found. Every row and price on the
 * screen comes from `find`, never from the AI.
 */
export class AskService {
  private readonly kept = new Map<string, Kept>();
  private running: AbortController | null = null;
  private downloading: AbortController | null = null;
  private percent: number | null = null;

  constructor(
    private readonly ctx: ServiceContext,
    private readonly lists: ListsService,
    private readonly matches: MatchService,
    private readonly options: Options = {},
  ) {}

  private get ai(): AiProvider | undefined {
    return this.ctx.ai;
  }

  // ---- the AI on this computer ----

  async status(): Promise<AiStatus & { download: AiDownload }> {
    this.ctx.session.requireUser();
    const status = (await this.ai?.status()) ?? { state: 'notRunning' as const, model: '' };
    return { ...status, download: { running: this.downloading !== null, percent: this.percent } };
  }

  /** Downloads the free model. Only an admin, because it is large and stays on the computer. */
  async download(onChange: (d: AiDownload) => void = () => undefined): Promise<AiStatus> {
    this.ctx.session.requireAdmin();
    const ai = this.ai;
    if (!ai) throw new ServiceError('VALIDATION', 'The AI is not available on this computer.');
    if (this.downloading) throw new ServiceError('VALIDATION', 'The download is already running.');
    const control = new AbortController();
    this.downloading = control;
    this.percent = null;
    onChange({ running: true, percent: null });
    try {
      await ai.download((percent) => {
        if (percent === this.percent) return;
        this.percent = percent;
        onChange({ running: true, percent });
      }, control.signal);
    } catch {
      throw new ServiceError(
        'OFFLINE',
        'The download stopped. Check the internet connection and the free space on this computer, then try again.',
      );
    } finally {
      this.downloading = null;
      this.percent = null;
      onChange({ running: false, percent: null });
    }
    return ai.status();
  }

  /** Stops anything that is still running, when the app closes. */
  close(): void {
    this.running?.abort();
    this.downloading?.abort();
  }

  // ---- asking ----

  suggestions(): AskSuggestion[] {
    const me = this.ctx.session.requireUser();
    let latest: Requirement | undefined;
    for (const r of this.ctx.cache.list('requirements', { unordered: true })) {
      if (r.party !== 'buyer' || r.waitingOn === 'none' || r.handledBy !== me.id) continue;
      if (!latest || r.updatedAt > latest.updatedAt) latest = r;
    }
    return [
      { kind: 'notCalledThisWeek' },
      ...(latest ? [{ kind: 'draftReply' as const, name: latest.name }] : []),
      { kind: 'buildersReady' },
    ];
  }

  /** What the records and files say, without any AI. */
  async find(input: unknown): Promise<AskFound> {
    this.ctx.session.requireUser();
    const started = Date.now();
    this.cancel(); // a new question replaces the one the AI is still working on
    const { question } = questionSchema.parse(input);
    const properties = this.ctx.cache.listProperties();
    const query = readQuestion(question, this.areaNames(properties));
    const labelOf = this.labelOf();

    const build = new Builder();
    let kind: AskKind;
    let table: AskTable | null;
    let propertyIds: string[] = [];

    if (query.intent === 'notCalled') {
      kind = 'notCalled';
      table = this.notCalled(query, build, labelOf);
    } else {
      const people = this.peopleNamed(question);
      const rows = query.intent === 'find' ? this.propertyRows(query, properties, build, labelOf) : null;
      if (rows && rows.table.total > 0) {
        kind = 'properties';
        table = rows.table;
        propertyIds = rows.ids;
      } else if (query.party === 'buyer' && query.hasFilters && query.intent === 'find') {
        const buyers = this.buyersWanting(query);
        kind = buyers.length > 0 ? 'people' : 'nothing';
        table = this.peopleTable(buyers, build, labelOf);
      } else {
        kind = people.length > 0 ? (query.intent === 'draftReply' ? 'reply' : 'people') : 'nothing';
        table = this.peopleTable(people, build, labelOf, true);
      }
      // A question about rows of properties is answered by the rows. Anything else also looks inside the files.
      const inTable = new Set(build.all().map((e) => e.source.title));
      const passages = this.ctx.indexStore?.passages(question, maxSnippets, this.ctx.computerId) ?? [];
      const useful = query.intent === 'draftReply' ? [] : passages.filter((p) => !inTable.has(p.fileName));
      for (const p of useful) {
        const path = this.ctx.indexStore?.pathOf(p.fileId);
        build.file(
          { title: p.fileName, place: p.location, fileType: p.fileType, computerName: p.computerName },
          p.text,
          path,
          p.snippet,
        );
      }
      if (kind === 'nothing' && useful.length > 0) kind = 'files';
    }

    const evidence = build.all();
    const found: AskFound = {
      id: this.ctx.newId(),
      question,
      kind,
      ...(query.days ? { days: query.days } : {}),
      table: table && table.rows.length > 0 ? table : null,
      sources: evidence.map((e) => e.source),
      excerpts: build.excerpts,
      // Counting calls needs no AI, and with nothing found there is nothing for it to read.
      wantsAi: kind !== 'nothing' && kind !== 'notCalled',
      canMatchBuyers: propertyIds.length > 0,
      ...(await this.coverage()),
    };
    this.keep({ found, evidence, propertyIds });
    // Only the length and the time are logged, never the question (docs/05 section 4).
    console.info(`Ask: ${question.length} letters, found in ${Date.now() - started} ms`);
    return found;
  }

  /** Asks the AI for a sentence about what `find` found. Slow on an office computer, so the screen shows the rows first. */
  async explain(id: unknown): Promise<AskAnswer> {
    this.ctx.session.requireUser();
    const { found, evidence } = this.get(id);
    if (!found.wantsAi || evidence.length === 0) return { status: 'unavailable' };
    const ai = this.ai;
    if (!ai || (await ai.status()).state !== 'ready') return { status: 'unavailable' };

    this.cancel();
    const control = new AbortController();
    this.running = control;
    const started = Date.now();
    const timeout = AbortSignal.timeout(this.options.timeoutMs ?? 180_000);
    try {
      const used = pick(evidence);
      const sources = used.map((e) => `[${e.source.id}] ${describe(e)}`).join('\n');
      const user = `Sources:\n${sources}\n\nQuestion: ${stripContacts(found.question)}`;
      const request = {
        system: found.kind === 'reply' ? replyPrompt : answerPrompt,
        user,
        schema: answerSchema(used.map((e) => e.source.id)),
        signal: AbortSignal.any([control.signal, timeout]),
      };
      // One more try when the reply is not in the right form or not supported (docs/05 section 4).
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const reply = readReply(await ai.complete(request));
        if (!reply) continue;
        const text = tidy(reply.answer);
        const ids = reply.sources.filter((s) => used.some((e) => e.source.id === s));
        if (!text || ids.length === 0 || unsupportedNumbers(text, user).length > 0) continue;
        return { status: 'ok', text, sourceIds: [...new Set(ids)] };
      }
      return { status: 'unsupported' };
    } catch (err) {
      if (control.signal.aborted) return { status: 'cancelled' };
      if (timeout.aborted) return { status: 'tooSlow' };
      if (err instanceof AiUnavailableError) return { status: 'unavailable' };
      throw err;
    } finally {
      if (this.running === control) this.running = null;
      console.info(`Ask: AI finished in ${Date.now() - started} ms`);
    }
  }

  cancel(): void {
    this.running?.abort();
    this.running = null;
  }

  /** "Match with buyers": the open buyers that fit the properties in an answer. */
  async matchBuyers(id: unknown): Promise<AskFound> {
    this.ctx.session.requireUser();
    this.cancel();
    const from = this.get(id);
    const labelOf = this.labelOf();
    const build = new Builder();
    const pairs = this.matches.buyersFor(from.propertyIds);
    const rows = pairs.slice(0, maxTableRows).map(({ buyer, title, met, total }) => ({
      cells: [buyer.name, requirementSummary(buyer, labelOf), title, `${met}/${total}`],
      sourceId: build.record(buyer, ''),
    }));
    const found: AskFound = {
      id: this.ctx.newId(),
      question: from.found.question,
      kind: 'matchBuyers',
      table: rows.length
        ? { columns: ['name', 'wants', 'property', 'fits'], rows, total: pairs.length }
        : null,
      sources: build.all().map((e) => e.source),
      excerpts: [],
      wantsAi: false,
      canMatchBuyers: false,
      ...(await this.coverage()),
    };
    this.keep({ found, evidence: build.all(), propertyIds: [] });
    return found;
  }

  // ---- using an answer ----

  /** The path of a file in an answer, for the main process to open. The screen only names the source. */
  fileToOpen(input: unknown): string {
    this.ctx.session.requireUser();
    const { answerId, sourceId } = openSourceSchema.parse(input);
    const e = this.get(answerId).evidence.find((x) => x.source.id === sourceId);
    if (!e || e.source.kind !== 'file')
      throw new ServiceError('NOT_FOUND', 'This file is no longer in the list.');
    if (e.source.computerName && e.source.computerName !== this.ctx.computerId) {
      throw new ServiceError('VALIDATION', `This file is on ${e.source.computerName}, not on this computer.`);
    }
    if (!e.path || !existsSync(e.path)) {
      throw new ServiceError('NOT_FOUND', 'This file is not on this computer any more.');
    }
    return e.path;
  }

  /** Checks there is a table to save, before the save window opens. */
  requireTable(id: unknown): AskTable {
    this.ctx.session.requireUser();
    const table = this.get(id).found.table;
    if (!table) throw new ServiceError('VALIDATION', 'There is no table to save.');
    return table;
  }

  async saveExcel(id: unknown, headers: readonly string[], path: string): Promise<number> {
    const user = this.ctx.session.requireUser();
    const table = this.requireTable(id);
    const { found } = this.get(id);
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Answer');
    sheet.addRow([...headers]);
    for (const row of table.rows) {
      const s = found.sources.find((x) => x.id === row.sourceId);
      sheet.addRow([...row.cells, s ? `${s.title}, ${s.place}` : '']);
    }
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    await book.xlsx.writeFile(path);
    writeAudit(
      this.ctx,
      'export',
      'askAi',
      '',
      `${user.name} saved ${table.rows.length} Ask AI rows to Excel`,
    );
    return table.rows.length;
  }

  // ---- finding ----

  private get(id: unknown): Kept {
    const kept = this.kept.get(answerIdSchema.parse(id));
    if (!kept) throw new ServiceError('NOT_FOUND', 'This answer is no longer open. Ask again.');
    return kept;
  }

  private keep(k: Kept): void {
    this.kept.set(k.found.id, k);
    const oldest = this.kept.keys().next();
    if (this.kept.size > keptAnswers && !oldest.done) this.kept.delete(oldest.value);
  }

  private areaNames(properties: readonly StoredProperty[]): string[] {
    const names = this.lists.options('areas').flatMap((o) => [head(o.label), ...o.aliases]);
    // Thousands of properties share a few hundred areas, and each name is looked for in the question.
    return [...new Set([...names, ...properties.map((p) => head(p.locationText))])];
  }

  private labelOf(): LabelOf {
    const labels = new Map<string, string>();
    for (const o of this.ctx.cache.list('listOptions', { unordered: true })) {
      if (!o.deletedAt) labels.set(`${o.listKey}:${o.value}`, o.label);
    }
    return (listKey, value) => labels.get(`${listKey}:${value}`) ?? value;
  }

  private live(): Requirement[] {
    return this.ctx.cache.list('requirements').filter((r) => !r.deletedAt);
  }

  /** Rows from files, and sellers' and builders' records, that fit what the question asks for. */
  private propertyRows(q: AskQuery, properties: readonly StoredProperty[], build: Builder, labelOf: LabelOf) {
    if (!q.hasFilters || q.party === 'buyer') return null;
    const today = this.ctx.clock().toISOString().slice(0, 10);
    const isReady = (p: PropertyRow) => (p.readyFrom !== undefined && p.readyFrom <= today ? 0 : 1);
    const files = q.party === 'seller' ? [] : properties.filter((p) => fitsQuestion(p, q));
    const owners = this.live().filter(
      (r) => r.party !== 'buyer' && r.waitingOn !== 'none' && (!q.party || r.party === q.party),
    );
    const records = this.matches.asProperties(owners).filter(({ p }) => fitsQuestion(p, q));

    type Item = { p: PropertyRow; add: () => string };
    const items: Item[] = [
      ...files.map((p): Item => ({ p, add: () => build.property(p, this.facts(p)) })),
      ...records.map(({ r, p }): Item => ({ p, add: () => build.record(r, requirementSummary(r, labelOf)) })),
    ];
    if (q.ready) items.sort((a, b) => isReady(a.p) - isReady(b.p));

    const allLand = items.every(({ p }) => p.propertyType === 'land');
    const columns: AskColumn[] = [
      allLand ? 'plot' : 'property',
      'size',
      'price',
      ...(q.ready ? ['ready' as const] : []),
    ];
    const table: AskTable = {
      columns,
      rows: items.slice(0, maxTableRows).map(({ p, add }) => ({
        cells: [
          this.titleOf(p),
          sizeOf(p),
          priceOf(p),
          ...(q.ready ? [p.readyFrom ? (p.readyFrom <= today ? 'Now' : shortDay(p.readyFrom)) : ''] : []),
        ],
        sourceId: add(),
      })),
      total: items.length,
    };
    return { table, ids: files.slice(0, maxTableRows).map((p) => p.id) };
  }

  private titleOf(p: PropertyRow): string {
    const area = head(p.locationText);
    return area && !normaliseText(p.title).includes(normaliseText(area)) ? `${p.title}, ${area}` : p.title;
  }

  private facts(p: PropertyRow): string {
    return [
      this.titleOf(p),
      sizeOf(p),
      priceOf(p),
      p.sizeSqft ? `${p.sizeSqft.toLocaleString('en-IN')} sq ft` : '',
      p.facing ? `${p.facing} facing` : '',
      p.floor !== undefined ? `floor ${p.floor}` : '',
      ...(p.features ?? []),
      p.readyFrom ? `ready from ${shortDay(p.readyFrom)}` : '',
    ]
      .filter(Boolean)
      .join(', ');
  }

  private buyersWanting(q: AskQuery): Requirement[] {
    const buyers = this.live().filter((r) => r.party === 'buyer' && r.waitingOn !== 'none');
    return this.matches
      .asProperties(buyers)
      .filter(({ p }) => fitsQuestion(p, q))
      .map(({ r }) => r);
  }

  /** Records whose name or number is in the question. A full name beats a part of a name. */
  private peopleNamed(question: string): Requirement[] {
    const words = new Set(
      (question.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => w.length > 2),
    );
    const flat = normaliseText(question);
    const scored: { r: Requirement; score: number }[] = [];
    for (const r of this.live()) {
      if (r.number && flat.includes(normaliseText(r.number))) {
        scored.push({ r, score: 100 });
        continue;
      }
      const name = (r.name.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => w.length > 2);
      const hit = name.filter((w) => words.has(w)).length;
      if (hit > 0) scored.push({ r, score: hit });
    }
    const best = scored.reduce((m, s) => Math.max(m, s.score), 0);
    return scored.filter((s) => s.score === best).map((s) => s.r);
  }

  private peopleTable(
    people: Requirement[],
    build: Builder,
    labelOf: LabelOf,
    withNotes = false,
  ): AskTable | null {
    if (people.length === 0) return null;
    const notes = withNotes ? this.notesOf(new Set(people.slice(0, maxPeople).map((r) => r.id))) : new Map();
    return {
      columns: ['name', 'wants', 'area'],
      rows: people.slice(0, maxTableRows).map((r) => {
        const said = (notes.get(r.id) as string[] | undefined) ?? [];
        const details = typeof r.data['details'] === 'string' ? r.data['details'] : '';
        const text = [requirementSummary(r, labelOf), head(r.locationText), details, ...said]
          .filter(Boolean)
          .join('. ');
        return {
          cells: [r.name, requirementSummary(r, labelOf), head(r.locationText)],
          sourceId: build.record(r, text),
        };
      }),
      total: people.length,
    };
  }

  /** The latest three call notes of each record, newest first. */
  private notesOf(ids: ReadonlySet<string>): Map<string, string[]> {
    const out = new Map<string, string[]>();
    const notes = this.ctx.cache
      .list('callNotes', { unordered: true })
      .filter((n) => !n.deletedAt && ids.has(n.requirementId))
      .sort((a, b) => b.notedAt.localeCompare(a.notedAt));
    for (const n of notes) {
      const list = out.get(n.requirementId) ?? [];
      if (list.length < 3) list.push(`Call on ${shortDay(n.notedAt)}: ${n.body}`);
      out.set(n.requirementId, list);
    }
    return out;
  }

  /** Open records with no call note in the last days. The longest wait is first. */
  private notCalled(q: AskQuery, build: Builder, labelOf: LabelOf): AskTable {
    const last = new Map<string, string>();
    for (const n of this.ctx.cache.list('callNotes', { unordered: true })) {
      if (!n.deletedAt && n.notedAt > (last.get(n.requirementId) ?? '')) last.set(n.requirementId, n.notedAt);
    }
    const since = new Date(this.ctx.clock().getTime() - (q.days ?? 7) * dayMs).toISOString();
    const users = new Map(this.ctx.session.users().map((u) => [u.id, u.name]));
    const waiting = this.live()
      .filter((r) => r.waitingOn !== 'none' && (!q.party || r.party === q.party))
      .filter((r) => (last.get(r.id) ?? '') < since)
      .sort((a, b) => (last.get(a.id) ?? '').localeCompare(last.get(b.id) ?? ''));
    return {
      columns: ['name', 'wants', 'lastCall', 'handledBy'],
      rows: waiting.slice(0, maxTableRows).map((r) => {
        const at = last.get(r.id);
        return {
          cells: [
            r.name,
            requirementSummary(r, labelOf),
            at ? shortDay(at) : '',
            users.get(r.handledBy) ?? '',
          ],
          sourceId: build.record(r, ''),
        };
      }),
      total: waiting.length,
    };
  }

  /** What was looked at and what was not, so an answer never seems more complete than it is (docs/05 principle 3). */
  private async coverage(): Promise<Pick<AskFound, 'scope' | 'checked' | 'waiting' | 'off'>> {
    const progress = this.ctx.indexer?.progress();
    const late = new Promise<ComputerInfo[]>((r) => setTimeout(() => r([]), 1500).unref());
    const computers = await Promise.race([this.ctx.adapter.computers().catch(() => []), late]);
    const now = this.ctx.clock().getTime();
    return {
      scope: 'thisComputer',
      checked: { files: progress?.indexed ?? 0, fileTypes: this.ctx.indexer?.fileTypes() ?? [] },
      waiting: progress?.waiting ?? 0,
      off: computers
        .filter((c) => c.id !== this.ctx.computerId && c.fileCount > 0)
        .filter((c) => now - new Date(c.lastSeen).getTime() >= onlineWithinMs)
        .map((c) => ({ name: c.name, files: c.fileCount })),
    };
  }
}

function sizeOf(p: PropertyRow): string {
  if (p.grounds !== undefined)
    return `${Number(p.grounds.toFixed(2))} ${p.grounds === 1 ? 'ground' : 'grounds'}`;
  if (p.bedrooms !== undefined) return `${p.bedrooms} BHK`;
  return p.sizeSqft ? `${p.sizeSqft.toLocaleString('en-IN')} sq ft` : '';
}

const priceOf = (p: PropertyRow): string =>
  p.priceMin === undefined || p.priceMax === undefined
    ? ''
    : formatPrice({ min: p.priceMin, max: p.priceMax });

/** Collects the sources of an answer and gives each its id. */
class Builder {
  private readonly items: Evidence[] = [];
  readonly excerpts: AskFound['excerpts'] = [];

  all(): Evidence[] {
    return this.items;
  }

  property(p: StoredProperty, text: string): string {
    const { fileName, locator, fileType, computerName } = p.source;
    return this.add({ kind: 'file', title: fileName, place: locator, fileType, computerName }, text, p.path);
  }

  record(r: Requirement, text: string): string {
    const had = this.items.find((e) => e.source.requirementId === r.id);
    if (had) return had.source.id;
    return this.add(
      { kind: 'record', title: r.name, place: r.number, party: r.party, requirementId: r.id },
      text,
    );
  }

  file(
    source: Omit<AskSource, 'id' | 'kind'>,
    text: string,
    path: string | undefined,
    excerpt: string,
  ): void {
    const sourceId = this.add({ kind: 'file', ...source }, text, path);
    this.excerpts.push({ sourceId, text: excerpt });
  }

  private add(source: Omit<AskSource, 'id'>, text: string, path?: string): string {
    const id = `S${this.items.length + 1}`;
    // Phone numbers and emails never reach the AI (docs/07 section E).
    this.items.push({ source: { id, ...source }, text: stripContacts(text), ...(path ? { path } : {}) });
    return id;
  }
}

const describe = (e: Evidence): string =>
  e.source.kind === 'record'
    ? `Record ${e.source.title} (${e.source.party}): ${e.text}`
    : `File ${e.source.title}: ${e.text}`;

/** The first sources that fit in the limit. */
function pick(evidence: readonly Evidence[]): Evidence[] {
  const out: Evidence[] = [];
  let room = maxPromptCharacters;
  for (const e of evidence.slice(0, maxSnippets)) {
    const size = describe(e).length;
    if (size > room) break;
    room -= size;
    out.push(e);
  }
  const first = evidence[0];
  return out.length === 0 && first ? [{ ...first, text: first.text.slice(0, maxPromptCharacters) }] : out;
}

function readReply(json: string): z.infer<typeof replySchema> | null {
  try {
    const parsed = replySchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Takes the source ids out of the sentence. They are shown in the list beside it. */
const tidy = (text: string): string =>
  stripContacts(text)
    .replace(/\s*[[(]S\d+(?:\s*,\s*S\d+)*[\])]/g, '')
    .trim();

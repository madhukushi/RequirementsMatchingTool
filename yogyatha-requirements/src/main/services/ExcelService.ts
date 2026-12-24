import { basename } from 'node:path';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import {
  convertRow,
  importTargetKeys,
  importTargets,
  missingRequired,
  suggestMapping,
  type ImportContext,
  type ImportedValues,
  type ImportMapping,
  type ImportTargetKey,
} from '../../shared/importExport';
import { formatMobile } from '../../shared/validation';
import { requirementSummary } from '../../shared/summary';
import { writeAudit } from './audit';
import type { ServiceContext } from './context';
import { ServiceError } from './errors';
import type { ListsService } from './ListsService';
import type { RequirementsService, RequirementQuery } from './RequirementsService';

/** Largest file the import accepts. A sheet of 20,000 rows is well under this. */
export const maxImportRows = 20_000;

export const importMappingSchema = z.object(
  Object.fromEntries(importTargetKeys.map((k) => [k, z.number().int().min(-1).max(500)])) as Record<
    ImportTargetKey,
    z.ZodNumber
  >,
);
export const importRequestSchema = z.object({
  importId: z.string().min(1),
  mapping: importMappingSchema,
  /** Leave out rows whose mobile number is already on a record, or earlier in the same file. On unless set to false. */
  skipDuplicates: z.boolean().optional(),
});
export type ImportRequest = z.infer<typeof importRequestSchema>;

export interface ImportFileInfo {
  importId: string;
  fileName: string;
  headers: string[];
  /** The first rows, so the person can see what each column holds. */
  sample: string[][];
  rowCount: number;
  suggested: ImportMapping;
}

export interface RejectedRow {
  /** Row number in the sheet, counting the header as row 1. */
  row: number;
  reason: string;
}

export interface DuplicateRow {
  row: number;
  /** The record that already has this number. */
  number: string;
  name: string;
}

export interface ImportPreview {
  valid: number;
  /** Valid rows whose mobile number is already on a record, or earlier in the file. */
  duplicates: number;
  duplicateExamples: DuplicateRow[];
  rejected: number;
  /** The first few problems. The full list is in the error file. */
  problems: RejectedRow[];
  /** Import columns that must be mapped and are not. */
  missing: ImportTargetKey[];
}

export interface ImportOutcome {
  created: number;
  rejected: number;
  /** Rows left out because the mobile number is already in the app. */
  skipped: number;
  /** The person stopped the import before the last row. */
  stopped: boolean;
  /** Names this import, for Undo. */
  importId: string;
}

interface PendingImport {
  fileName: string;
  headers: string[];
  rows: string[][];
  /** Rows that were not imported, with the reason: a problem in the row, or a number already in the app. */
  rejected: (RejectedRow & { cells: string[] })[];
}

interface CheckedRow {
  row: number;
  cells: string[];
  values: ImportedValues;
}

const sampleRows = 5;

function cellText(cell: ExcelJS.Cell): string {
  // `text` gives what Excel shows: formula results, dates and rich text are already turned into plain text.
  return (cell.text ?? '').trim();
}

/** Reads and writes .xlsx files for the Requirements screen. File paths always come from the main process. */
export class ExcelService {
  private readonly pending = new Map<string, PendingImport>();
  private readonly stopRequested = new Set<string>();

  constructor(
    private readonly ctx: ServiceContext,
    private readonly requirements: RequirementsService,
    private readonly lists: ListsService,
  ) {}

  /** Reads the first sheet. Row 1 is the header row. */
  async openImport(path: string): Promise<ImportFileInfo> {
    this.ctx.session.requireUser();
    const book = new ExcelJS.Workbook();
    try {
      await book.xlsx.readFile(path);
    } catch {
      throw new ServiceError('VALIDATION', 'This file could not be read. Choose an Excel file (.xlsx).');
    }
    const sheet = book.worksheets[0];
    if (!sheet || sheet.rowCount < 2) {
      throw new ServiceError('VALIDATION', 'The first sheet has no rows to import.');
    }
    if (sheet.rowCount - 1 > maxImportRows) {
      throw new ServiceError(
        'VALIDATION',
        `The sheet has more than ${maxImportRows} rows. Split it into smaller files.`,
      );
    }

    const width = Math.min(sheet.columnCount, 200);
    const headers: string[] = [];
    for (let c = 1; c <= width; c += 1) headers.push(cellText(sheet.getRow(1).getCell(c)) || `Column ${c}`);
    const rows: string[][] = [];
    for (let r = 2; r <= sheet.rowCount; r += 1) {
      const row = sheet.getRow(r);
      const cells: string[] = [];
      for (let c = 1; c <= width; c += 1) cells.push(cellText(row.getCell(c)));
      if (cells.some((t) => t !== '')) rows.push(cells.concat([String(r)]));
    }
    if (rows.length === 0) throw new ServiceError('VALIDATION', 'The first sheet has no rows to import.');

    const importId = this.ctx.newId();
    this.pending.set(importId, { fileName: basename(path), headers, rows, rejected: [] });
    return {
      importId,
      fileName: basename(path),
      headers,
      sample: rows.slice(0, sampleRows).map((r) => r.slice(0, width)),
      rowCount: rows.length,
      suggested: suggestMapping(headers),
    };
  }

  /** Checks every row with the chosen columns, without saving anything. */
  preview(input: unknown): ImportPreview {
    const { importId, mapping } = importRequestSchema.parse(input);
    const pending = this.need(importId);
    const missing = missingRequired(mapping);
    if (missing.length > 0) {
      return { valid: 0, duplicates: 0, duplicateExamples: [], rejected: 0, problems: [], missing };
    }
    const { rejected, valid } = this.check(pending, mapping);
    const { duplicates } = this.splitDuplicates(valid);
    return {
      valid: valid.length,
      duplicates: duplicates.length,
      duplicateExamples: duplicates
        .slice(0, 3)
        .map((d) => ({ row: d.row.row, number: d.of.number, name: d.of.name })),
      rejected: rejected.length,
      problems: rejected.slice(0, 5),
      missing: [],
    };
  }

  /** Asks a running import to stop after the batch it is on. The rows already added stay and can be undone. */
  cancel(importId: string): void {
    this.ctx.session.requireUser();
    if (this.pending.has(importId)) this.stopRequested.add(importId);
  }

  /** Adds the valid rows. Rows with a problem are kept for the error file. */
  async run(input: unknown): Promise<ImportOutcome> {
    const { importId, mapping, skipDuplicates } = importRequestSchema.parse(input);
    const pending = this.need(importId);
    if (missingRequired(mapping).length > 0) {
      throw new ServiceError('VALIDATION', 'Choose a column for every field marked required.');
    }
    const { rejected, valid } = this.check(pending, mapping);
    const { fresh, duplicates } = this.splitDuplicates(valid);
    const skip = skipDuplicates !== false;
    const toAdd = skip ? fresh : valid;
    const skipped = skip ? duplicates : [];
    pending.rejected = [
      ...rejected,
      ...skipped.map((d) => ({
        row: d.row.row,
        reason: `The mobile number is already on ${d.of.number} (${d.of.name}).`,
        cells: d.row.cells,
      })),
    ].sort((a, b) => a.row - b.row);

    this.stopRequested.delete(importId);
    const result = await this.requirements.importMany(
      toAdd.map((r) => r.values),
      pending.fileName,
      { importId, shouldStop: () => this.stopRequested.has(importId) },
    );
    this.stopRequested.delete(importId);
    return {
      created: result.created.length,
      rejected: rejected.length,
      skipped: skipped.length,
      stopped: result.stopped,
      importId,
    };
  }

  /** The rows that were not imported, in their own columns plus the reason, as a workbook the person can fix and re-import. */
  async writeErrorList(importId: string, path: string): Promise<number> {
    this.ctx.session.requireUser();
    const pending = this.need(importId);
    if (pending.rejected.length === 0) throw new ServiceError('NOT_FOUND', 'There are no rejected rows.');
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Rejected rows');
    sheet.addRow(['Row in your file', 'Why it was not imported', ...pending.headers]);
    for (const r of pending.rejected)
      sheet.addRow([r.row, r.reason, ...r.cells.slice(0, pending.headers.length)]);
    sheet.getRow(1).font = { bold: true };
    await book.xlsx.writeFile(path);
    return pending.rejected.length;
  }

  /** Saves the records the list is showing (the same filters and search) as an Excel file. */
  async exportList(query: RequirementQuery, path: string): Promise<number> {
    const user = this.ctx.session.requireUser();
    const rows = this.requirements.list(query);
    const labelOf = this.labeller();
    const users = new Map(this.ctx.session.users().map((u) => [u.id, u.name]));
    const stages = new Map(this.lists.options('stages').map((o) => [o.value, o.label]));

    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Requirements');
    sheet.addRow([
      'Number',
      'Name',
      'Party',
      'Requirement',
      'Location',
      'Contact',
      'Alternate contact',
      'Stage',
      'Handled by',
      'Added on',
    ]);
    for (const r of rows) {
      sheet.addRow([
        r.number,
        r.name,
        r.party[0]?.toUpperCase() + r.party.slice(1),
        requirementSummary(r, labelOf),
        r.locationText,
        // Text, so Excel keeps the number as typed.
        formatMobile(r.contact),
        r.altContact ? formatMobile(r.altContact) : '',
        stages.get(r.stage) ?? r.stage,
        users.get(r.handledBy) ?? r.handledBy,
        r.createdAt.slice(0, 10),
      ]);
    }
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    await book.xlsx.writeFile(path);
    writeAudit(
      this.ctx,
      'export',
      'requirements',
      '',
      `${user.name} exported ${rows.length} requirements to Excel`,
    );
    return rows.length;
  }

  // ---- helpers ----

  private need(importId: string): PendingImport {
    const pending = this.pending.get(importId);
    if (!pending) throw new ServiceError('NOT_FOUND', 'This import has expired. Choose the file again.');
    return pending;
  }

  private check(pending: PendingImport, mapping: ImportMapping) {
    const user = this.ctx.session.requireUser();
    const options = (key: string) =>
      this.lists.options(key, 'active').map((o) => ({ value: o.value, label: o.label }));
    const ctx: ImportContext = {
      stages: options('stages'),
      propertyTypes: options('propertyTypes'),
      sizes: options('sizes'),
      users: this.ctx.session.users().map((u) => ({ value: u.id, label: u.name })),
      me: user.id,
    };
    const rejected: (RejectedRow & { cells: string[] })[] = [];
    const valid: CheckedRow[] = [];
    for (const cells of pending.rows) {
      const rowNumber = Number(cells[cells.length - 1]);
      const byTarget: Partial<Record<ImportTargetKey, string>> = {};
      for (const t of importTargets) {
        const at = mapping[t.key];
        if (at >= 0) byTarget[t.key] = cells[at] ?? '';
      }
      const result = convertRow(byTarget, ctx);
      const own = cells.slice(0, -1);
      if (result.ok) valid.push({ row: rowNumber, cells: own, values: result.values });
      else rejected.push({ row: rowNumber, reason: result.reason, cells: own });
    }
    return { rejected, valid };
  }

  /**
   * Splits the valid rows into new people and rows whose mobile number is already on a record, or on an earlier
   * row of the same file. A row is a duplicate of the first record or row that has the number.
   */
  private splitDuplicates(valid: CheckedRow[]) {
    const known = this.requirements.contactIndex();
    const fresh: CheckedRow[] = [];
    const duplicates: { row: CheckedRow; of: { number: string; name: string } }[] = [];
    for (const row of valid) {
      const numbers = [row.values.contact, row.values.altContact].filter((n): n is string => !!n);
      const hit = numbers.map((n) => known.get(n)).find((m) => m !== undefined);
      if (hit) {
        duplicates.push({ row, of: hit });
        continue;
      }
      fresh.push(row);
      for (const n of numbers)
        known.set(n, { id: '', number: `row ${row.row} of this file`, name: row.values.name });
    }
    return { fresh, duplicates };
  }

  private labeller() {
    const maps = new Map<string, Map<string, string>>();
    return (listKey: string, value: string): string => {
      let map = maps.get(listKey);
      if (!map) {
        map = new Map(this.lists.options(listKey).map((o) => [o.value, o.label]));
        maps.set(listKey, map);
      }
      return map.get(value) ?? value;
    };
  }
}

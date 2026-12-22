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
export const importRequestSchema = z.object({ importId: z.string().min(1), mapping: importMappingSchema });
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

export interface ImportPreview {
  valid: number;
  rejected: number;
  /** The first few problems. The full list is in the error file. */
  problems: RejectedRow[];
  /** Import columns that must be mapped and are not. */
  missing: ImportTargetKey[];
}

export interface ImportOutcome {
  created: number;
  rejected: number;
}

interface PendingImport {
  fileName: string;
  headers: string[];
  rows: string[][];
  rejected: (RejectedRow & { cells: string[] })[];
}

const sampleRows = 5;

function cellText(cell: ExcelJS.Cell): string {
  // `text` gives what Excel shows: formula results, dates and rich text are already turned into plain text.
  return (cell.text ?? '').trim();
}

/** Reads and writes .xlsx files for the Requirements screen. File paths always come from the main process. */
export class ExcelService {
  private readonly pending = new Map<string, PendingImport>();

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
    if (missing.length > 0) return { valid: 0, rejected: 0, problems: [], missing };
    const { rejected, valid } = this.check(pending, mapping);
    return { valid: valid.length, rejected: rejected.length, problems: rejected.slice(0, 5), missing: [] };
  }

  /** Adds the valid rows. Rows with a problem are kept for the error file. */
  async run(input: unknown): Promise<ImportOutcome> {
    const { importId, mapping } = importRequestSchema.parse(input);
    const pending = this.need(importId);
    if (missingRequired(mapping).length > 0) {
      throw new ServiceError('VALIDATION', 'Choose a column for every field marked required.');
    }
    const { rejected, valid } = this.check(pending, mapping);
    pending.rejected = rejected;
    const created = await this.requirements.importMany(valid, pending.fileName);
    return { created: created.length, rejected: rejected.length };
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
    const valid: ImportedValues[] = [];
    for (const cells of pending.rows) {
      const rowNumber = Number(cells[cells.length - 1]);
      const byTarget: Partial<Record<ImportTargetKey, string>> = {};
      for (const t of importTargets) {
        const at = mapping[t.key];
        if (at >= 0) byTarget[t.key] = cells[at] ?? '';
      }
      const result = convertRow(byTarget, ctx);
      if (result.ok) valid.push(result.values);
      else rejected.push({ row: rowNumber, reason: result.reason, cells: cells.slice(0, -1) });
    }
    return { rejected, valid };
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

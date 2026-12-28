import ExcelJS from 'exceljs';
import type { Extracted, SheetRows, TextPart } from './types';

/** The text of a cell, whatever it holds. */
export function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((r) => r.text).join('');
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
    if ('text' in value) return String(value.text);
    if ('error' in value) return '';
    return '';
  }
  return String(value).trim();
}

/** The first row with at least two filled cells is taken as the header. Every later row is read as "column: value" pairs. */
export async function extractXlsx(path: string): Promise<Extracted> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(path);
  const parts: TextPart[] = [];
  const sheets: SheetRows[] = [];

  book.eachSheet((sheet) => {
    let headers: string[] | null = null;
    const rows: SheetRows['rows'] = [];
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const cells: string[] = [];
      for (let c = 1; c <= row.cellCount; c += 1) cells.push(cellText(row.getCell(c).value));
      const filled = cells.filter(Boolean).length;
      if (!headers) {
        if (filled >= 2) headers = cells;
        return;
      }
      if (filled === 0) return;
      rows.push({ row: rowNumber, cells });
      const pairs = cells
        .map((v, i) => (v ? `${headers?.[i] || `column ${i + 1}`}: ${v}` : ''))
        .filter(Boolean);
      parts.push({ location: `${sheet.name}, row ${rowNumber}`, text: pairs.join('; ') });
    });
    if (headers) sheets.push({ name: sheet.name, headers, rows });
  });
  return { parts, sheets };
}

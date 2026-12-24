import { BrowserWindow, dialog } from 'electron';
import { z } from 'zod';
import { channels } from '../../shared/channels';
import { requirementQuerySchema } from '../services/RequirementsService';
import { importRequestSchema, type ExcelService } from '../services/ExcelService';
import { handle } from './handle';

const excelFilter = [{ name: 'Excel workbook', extensions: ['xlsx'] }];
const none = z.undefined();

/**
 * Excel import and export. The file picker is opened here, in the main process, so the renderer never names a path:
 * the only files that are read or written are the ones the person picks in the system dialogs.
 */
export function registerExcelHandlers(excel: ExcelService): void {
  const c = channels.excel;
  const parent = () => BrowserWindow.getFocusedWindow() ?? undefined;

  handle(c.chooseImport, none, async () => {
    const options = {
      title: 'Choose an Excel file',
      properties: ['openFile' as const],
      filters: excelFilter,
    };
    const win = parent();
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const path = picked.filePaths[0];
    if (picked.canceled || !path) return null;
    return excel.openImport(path);
  });

  handle(c.previewImport, importRequestSchema, (x) => excel.preview(x));
  handle(c.runImport, importRequestSchema, (x) => excel.run(x));
  handle(c.cancelImport, z.string().min(1), (importId) => (excel.cancel(importId), null));

  async function savePath(defaultName: string, title: string): Promise<string | null> {
    const options = { title, defaultPath: defaultName, filters: excelFilter };
    const win = parent();
    const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    return picked.canceled || !picked.filePath ? null : picked.filePath;
  }

  handle(c.saveImportErrors, z.string().min(1), async (importId) => {
    const path = await savePath('Rows not imported.xlsx', 'Save the rows that were not imported');
    if (!path) return null;
    return { count: await excel.writeErrorList(importId, path) };
  });

  handle(c.exportList, requirementQuerySchema, async (query) => {
    const day = new Date().toISOString().slice(0, 10);
    const path = await savePath(`Requirements ${day}.xlsx`, 'Save the list as an Excel file');
    if (!path) return null;
    return { count: await excel.exportList(query, path) };
  });
}

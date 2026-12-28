import { BrowserWindow, dialog, shell } from 'electron';
import { z } from 'zod';
import { channels } from '../../shared/channels';
import type { AiDownload } from '../../shared/ask';
import { ollamaSite } from '../ai/OllamaProvider';
import { answerIdSchema, openSourceSchema, questionSchema, type AskService } from '../services/AskService';
import { ServiceError } from '../services/errors';
import { handle } from './handle';

const none = z.undefined();
const saveSchema = z.object({ answerId: answerIdSchema, headers: z.array(z.string().max(60)).min(1).max(8) });

/** Ask AI. Files are opened by the source's name in a saved answer, so the window never supplies a path or a link. */
export function registerAskHandlers(ask: AskService): void {
  const c = channels.ask;

  handle(c.suggestions, none, () => ask.suggestions());
  handle(c.find, questionSchema, (x) => ask.find(x));
  handle(c.explain, answerIdSchema, (id) => ask.explain(id));
  handle(c.cancel, none, () => (ask.cancel(), null));
  handle(c.matchBuyers, answerIdSchema, (id) => ask.matchBuyers(id));
  handle(c.openSource, openSourceSchema, async (x) => {
    const error = await shell.openPath(ask.fileToOpen(x));
    if (error) throw new ServiceError('NOT_FOUND', 'The file could not be opened.');
    return null;
  });
  handle(c.saveExcel, saveSchema, async ({ answerId, headers }) => {
    ask.requireTable(answerId);
    const options = {
      title: 'Save the table as an Excel file',
      defaultPath: `Ask AI ${new Date().toISOString().slice(0, 10)}.xlsx`,
      filters: [{ name: 'Excel workbook', extensions: ['xlsx'] }],
    };
    const win = BrowserWindow.getFocusedWindow();
    const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (picked.canceled || !picked.filePath) return null;
    return { count: await ask.saveExcel(answerId, headers, picked.filePath) };
  });

  handle(c.status, none, () => ask.status());
  handle(c.download, none, () => ask.download(broadcast));
  handle(c.openSite, none, async () => {
    await shell.openExternal(ollamaSite);
    return null;
  });
}

function broadcast(download: AiDownload): void {
  for (const win of BrowserWindow.getAllWindows())
    win.webContents.send(channels.ask.downloadChanged, download);
}

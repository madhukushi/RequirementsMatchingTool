import { BrowserWindow, dialog } from 'electron';
import { z } from 'zod';
import { channels } from '../../shared/channels';
import { folderIdSchema, searchSchema, type IndexService } from '../services/IndexService';
import { handle } from './handle';

const none = z.undefined();

/**
 * Which folders this computer reads for AI. The folder picker is opened here, in the main process, so the window
 * never names a path: the only folders read are the ones the person picks in the system dialog.
 */
export function registerIndexHandlers(index: IndexService): void {
  const c = channels.index;

  handle(c.overview, none, () => index.overview());
  handle(c.acceptConsent, none, () => index.acceptConsent());
  handle(c.chooseFolder, none, async () => {
    const options = { title: 'Choose a folder for AI to read', properties: ['openDirectory' as const] };
    const win = BrowserWindow.getFocusedWindow();
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const path = picked.filePaths[0];
    if (picked.canceled || !path) return null;
    return index.addFolder(path);
  });
  handle(c.removeFolder, folderIdSchema, (id) => index.removeFolder(id));
  handle(c.setPaused, z.boolean(), (paused) => index.setPaused(paused));
  handle(c.readAgain, none, () => index.readAgain());
  handle(c.search, searchSchema, (input) => index.search(input));
}

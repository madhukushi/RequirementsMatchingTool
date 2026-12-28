import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { BrowserWindow, dialog, shell } from 'electron';
import { z } from 'zod';
import { attachmentTypes, maxAttachmentBytes } from '../../shared/attachments';
import { channels } from '../../shared/channels';
import { openAttachmentSchema, type AttachmentsService } from '../services/AttachmentsService';
import { ServiceError } from '../services/errors';
import type { IncomingFile } from '../services/PhotosService';
import { handle } from './handle';

/** Reads the chosen file. One that is too big is refused before it is read into memory. */
function read(path: string): IncomingFile {
  const name = basename(path);
  try {
    if (statSync(path).size > maxAttachmentBytes) return { name, error: 'This file is larger than 25 MB.' };
    return { name, data: readFileSync(path) };
  } catch {
    return { name, error: 'This file could not be read.' };
  }
}

/** The file of a File field. The picker opens here and the window only names files by id, so it never supplies a path. */
export function registerAttachmentHandlers(attachments: AttachmentsService): void {
  const c = channels.attachments;

  handle(c.choose, z.undefined(), async () => {
    const options = {
      title: 'Choose a file',
      properties: ['openFile' as const],
      filters: [
        { name: 'PDF, Word, Excel, PowerPoint', extensions: attachmentTypes.map((t) => t.toLowerCase()) },
      ],
    };
    const win = BrowserWindow.getFocusedWindow();
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const path = picked.filePaths[0];
    return picked.canceled || !path ? null : attachments.keep(read(path));
  });

  handle(c.open, openAttachmentSchema, async (x) => {
    const error = await shell.openPath(await attachments.pathToOpen(x));
    if (error) throw new ServiceError('NOT_FOUND', 'The file could not be opened.');
    return null;
  });
}

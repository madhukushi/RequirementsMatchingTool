import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { BrowserWindow, dialog } from 'electron';
import { z } from 'zod';
import { channels } from '../../shared/channels';
import { maxPhotoBytes, maxPhotosPerRecord } from '../../shared/photos';
import {
  attachStagedSchema,
  captionSchema,
  reorderPhotosSchema,
  type IncomingFile,
} from '../services/PhotosService';
import type { PhotosService } from '../services/PhotosService';
import { handle } from './handle';

const id = z.string().min(1);
const bytes = z.custom<Uint8Array>((v) => v instanceof Uint8Array, 'Expected the contents of a file');
const dropped = z.object({ name: z.string().max(260), data: bytes });
const droppedList = z.array(dropped).max(maxPhotosPerRecord);

const pictureFilter = [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png'] }];

/**
 * Photo handlers. The picker is opened here, in the main process, so the renderer never names a path: the only files
 * read are the ones the person picks in the system dialog. Dropped pictures arrive as bytes, and the service checks
 * what they really are before anything is stored.
 */
export function registerPhotoHandlers(photos: PhotosService): void {
  const c = channels.photos;

  /** The paths a person picked. Tests of a build that is not a release may name them instead of opening a dialog. */
  async function pick(multiple: boolean): Promise<string[] | null> {
    const preset = __DEMO_MODE__ ? process.env['YOGYATHA_TEST_PICK_PHOTOS'] : undefined;
    if (preset)
      return preset
        .split('|')
        .filter(Boolean)
        .slice(0, multiple ? undefined : 1);
    const options = {
      title: multiple ? 'Choose photos' : 'Choose a photo',
      properties: multiple ? (['openFile', 'multiSelections'] as const) : (['openFile'] as const),
      filters: pictureFilter,
    };
    const win = BrowserWindow.getFocusedWindow();
    const picked = win
      ? await dialog.showOpenDialog(win, { ...options, properties: [...options.properties] })
      : await dialog.showOpenDialog({ ...options, properties: [...options.properties] });
    return picked.canceled || picked.filePaths.length === 0 ? null : picked.filePaths;
  }

  /** Reads the chosen files. A file that is too big is refused before it is read into memory. */
  function readAll(paths: string[]): IncomingFile[] {
    return paths.slice(0, maxPhotosPerRecord + 5).map((path): IncomingFile => {
      const name = basename(path);
      try {
        if (statSync(path).size > maxPhotoBytes) return { name, error: 'This photo is larger than 10 MB.' };
        return { name, data: readFileSync(path) };
      } catch {
        return { name, error: 'This file could not be read.' };
      }
    });
  }

  handle(c.list, id, (requirementId) => photos.list(requirementId));

  handle(c.choose, id, async (requirementId) => {
    const paths = await pick(true);
    return paths ? photos.add(requirementId, readAll(paths)) : null;
  });
  handle(c.addDropped, z.object({ requirementId: id, files: droppedList }), (x) =>
    photos.add(x.requirementId, x.files),
  );

  const room = z.number().int().min(0).max(maxPhotosPerRecord);
  handle(c.chooseStaged, room, async (left) => {
    const paths = await pick(true);
    return paths ? photos.stage(readAll(paths), left) : null;
  });
  handle(c.stageDropped, z.object({ files: droppedList, room }), (x) => photos.stage(x.files, x.room));
  handle(c.discardStaged, z.array(id).max(maxPhotosPerRecord), (ids) => (photos.discardStaged(ids), null));
  handle(c.attachStaged, attachStagedSchema, (x) => photos.attachStaged(x));

  handle(c.update, z.object({ id, caption: captionSchema }), (x) => photos.update(x));
  handle(c.remove, id, (x) => (photos.remove(x), null));

  handle(c.chooseReplacement, id, async (photoId) => {
    const paths = await pick(false);
    const file = paths ? readAll(paths)[0] : undefined;
    return file ? photos.replace(photoId, file) : null;
  });
  handle(c.replaceDropped, z.object({ id, file: dropped }), (x) => photos.replace(x.id, x.file));

  handle(c.reorder, reorderPhotosSchema, (x) => photos.reorder(x));
  handle(c.image, z.object({ id, kind: z.enum(['thumb', 'view']) }), (x) => photos.image(x.id, x.kind));
  handle(c.retry, z.undefined(), () => (photos.retry(), null));
}

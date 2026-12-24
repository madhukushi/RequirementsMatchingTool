/** Rules and shapes for photos on a requirement (docs/01 Photos, docs/06 phase 6). Used by the main process and the screens. */

export const maxPhotosPerRecord = 10;
export const maxPhotoBytes = 10 * 1024 * 1024;
/** The thumbnail is drawn at 156 by 104. It is stored at twice that, so it stays sharp on a high-resolution screen. */
export const thumbWidth = 312;
export const thumbHeight = 208;

export type PhotoMime = 'image/jpeg' | 'image/png';

/** Looks at the first bytes, not the file name, so a renamed file is not taken for a picture. */
export function sniffImage(data: Uint8Array): PhotoMime | null {
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (
    data.length > 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  )
    return 'image/png';
  return null;
}

/**
 * ready: stored in the shared folder. waiting: on this PC, queued to upload. failed: the upload was refused and
 * will be tried again, or can be tried now with Retry.
 */
export type PhotoStatus = 'ready' | 'waiting' | 'failed';

export interface PhotoView {
  id: string;
  caption: string;
  position: number;
  status: PhotoStatus;
  /** Why an upload failed, in words for the person. */
  error?: string;
  /** Held with a draft on this PC. The record is not shared yet, so nothing is uploading. */
  staged?: boolean;
}

export interface PhotoSkip {
  name: string;
  reason: string;
}

export interface AddPhotosResult {
  added: PhotoView[];
  skipped: PhotoSkip[];
}

/** "thumb" is the small picture for the form. "view" is the large one for the viewer. */
export type PhotoImageKind = 'thumb' | 'view';

/** The caption a new photo starts with: its file name without the extension. */
export function captionFromName(name: string): string {
  const base = name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  return base.replace(/[_]+/g, ' ').trim().slice(0, 60);
}

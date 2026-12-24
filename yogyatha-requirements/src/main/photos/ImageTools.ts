/** Makes the small picture. The real one (electronImageTools.ts) uses Electron. Tests use a stand-in. */
export interface ImageTools {
  /** A JPEG thumbnail in the shape of the photo box, or null if the bytes cannot be opened as a picture. */
  thumbnail(data: Buffer): Buffer | null;
}

/** Used when no picture library is available: the thumbnail is the picture itself. */
export const plainImageTools: ImageTools = { thumbnail: (data) => data };

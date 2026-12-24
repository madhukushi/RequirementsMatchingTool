/**
 * Phone cameras store a picture the way the sensor saw it and add a note (EXIF "orientation") saying how to turn it.
 * A thumbnail made without that note would lie on its side. These two functions read the note and turn the pixels.
 */

/** 1 to 8, as in the EXIF standard. 1 (or anything unreadable) means "as it is". */
export function jpegOrientation(data: Uint8Array): number {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return 1;
  let pos = 2;
  while (pos + 4 <= data.length) {
    if (data[pos] !== 0xff) return 1;
    const marker = data[pos + 1] ?? 0;
    if (marker === 0xd9 || marker === 0xda) return 1; // end of image, or the picture data itself
    const length = ((data[pos + 2] ?? 0) << 8) | (data[pos + 3] ?? 0);
    if (marker === 0xe1 && length >= 16) {
      const start = pos + 4;
      const isExif =
        data[start] === 0x45 &&
        data[start + 1] === 0x78 &&
        data[start + 2] === 0x69 &&
        data[start + 3] === 0x66;
      if (isExif) return readTiffOrientation(data, start + 6, pos + 2 + length);
    }
    pos += 2 + length;
  }
  return 1;
}

function readTiffOrientation(data: Uint8Array, tiff: number, end: number): number {
  const little = data[tiff] === 0x49; // "II"
  const u16 = (p: number) =>
    little ? (data[p] ?? 0) | ((data[p + 1] ?? 0) << 8) : ((data[p] ?? 0) << 8) | (data[p + 1] ?? 0);
  const u32 = (p: number) =>
    little
      ? (data[p] ?? 0) + (data[p + 1] ?? 0) * 256 + (data[p + 2] ?? 0) * 65536 + (data[p + 3] ?? 0) * 16777216
      : (data[p] ?? 0) * 16777216 +
        (data[p + 1] ?? 0) * 65536 +
        (data[p + 2] ?? 0) * 256 +
        (data[p + 3] ?? 0);
  if (u16(tiff + 2) !== 42) return 1;
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > end) return 1;
  const count = u16(ifd);
  for (let i = 0; i < count; i += 1) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return 1;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

export interface Bitmap {
  /** Four bytes a pixel. The order of the colours does not matter here: each pixel moves as a whole. */
  data: Buffer;
  width: number;
  height: number;
}

/** Turns the pixels so the picture is upright. */
export function orientBitmap(src: Bitmap, orientation: number): Bitmap {
  if (orientation < 2 || orientation > 8) return src;
  const { width: w, height: h } = src;
  const swap = orientation >= 5;
  const width = swap ? h : w;
  const height = swap ? w : h;
  const out = Buffer.alloc(src.data.length);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let dx: number;
      let dy: number;
      switch (orientation) {
        case 2:
          dx = w - 1 - x;
          dy = y;
          break;
        case 3:
          dx = w - 1 - x;
          dy = h - 1 - y;
          break;
        case 4:
          dx = x;
          dy = h - 1 - y;
          break;
        case 5:
          dx = y;
          dy = x;
          break;
        case 6:
          dx = h - 1 - y;
          dy = x;
          break;
        case 7:
          dx = h - 1 - y;
          dy = w - 1 - x;
          break;
        default:
          dx = y;
          dy = w - 1 - x;
      }
      src.data.copy(out, (dy * width + dx) * 4, (y * w + x) * 4, (y * w + x) * 4 + 4);
    }
  }
  return { data: out, width, height };
}

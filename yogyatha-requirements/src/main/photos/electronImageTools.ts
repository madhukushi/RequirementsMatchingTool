import { nativeImage } from 'electron';
import { thumbHeight, thumbWidth } from '../../shared/photos';
import type { ImageTools } from './ImageTools';
import { jpegOrientation, orientBitmap } from './orientation';

/** The long side is cut down to this before turning, so a 12 megapixel photo does not cost a 48 MB bitmap. */
const workSize = 700;

export const electronImageTools: ImageTools = {
  thumbnail(data) {
    const original = nativeImage.createFromBuffer(data);
    if (original.isEmpty()) return null;
    const size = original.getSize();
    const shrink = Math.min(1, workSize / Math.max(size.width, size.height));
    const small =
      shrink < 1
        ? original.resize({
            width: Math.max(1, Math.round(size.width * shrink)),
            height: Math.max(1, Math.round(size.height * shrink)),
            quality: 'good',
          })
        : original;
    const dims = small.getSize();
    const upright = orientBitmap(
      { data: small.toBitmap(), width: dims.width, height: dims.height },
      jpegOrientation(data),
    );
    // Fill the 3 by 2 box, then cut off what spills over the edges.
    const scale = Math.max(thumbWidth / upright.width, thumbHeight / upright.height);
    const width = Math.max(thumbWidth, Math.ceil(upright.width * scale));
    const height = Math.max(thumbHeight, Math.ceil(upright.height * scale));
    const filled = nativeImage
      .createFromBitmap(upright.data, { width: upright.width, height: upright.height })
      .resize({ width, height, quality: 'best' });
    const cut = filled.crop({
      x: Math.floor((width - thumbWidth) / 2),
      y: Math.floor((height - thumbHeight) / 2),
      width: thumbWidth,
      height: thumbHeight,
    });
    return cut.toJPEG(82);
  },
};

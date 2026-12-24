import { readdirSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { jpegOrientation, orientBitmap } from '../../src/main/photos/orientation';
import { maxPhotoBytes, captionFromName, sniffImage } from '../../src/shared/photos';
import { makeBackendRig, newBuyerValues } from './helpers';

/** The first bytes of a real JPEG and PNG, then filler. The service looks at the start of the file, not its name. */
const jpeg = (size = 64) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size, 7)]);
const png = () =>
  Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 3)]);

describe('picture checks', () => {
  it('knows a picture by its first bytes, not by its name', () => {
    expect(sniffImage(jpeg())).toBe('image/jpeg');
    expect(sniffImage(png())).toBe('image/png');
    expect(sniffImage(Buffer.from('MZ this is a program'))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
  });

  it('starts a caption from the file name', () => {
    expect(captionFromName('C:\\Users\\Priya\\Front_view.JPG')).toBe('Front view');
    expect(captionFromName('IMG_2041.jpeg')).toBe('IMG 2041');
    expect(captionFromName('a'.repeat(100) + '.png')).toHaveLength(60);
  });
});

/** A JPEG header holding an EXIF note with the given orientation, in either byte order. */
function jpegWithOrientation(value: number, little: boolean): Buffer {
  const u16 = (n: number) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n: number) => (little ? [n & 255, (n >> 8) & 255, 0, 0] : [0, 0, n >> 8, n & 255]);
  const tiff = [
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...u16(42),
    ...u32(8),
    ...u16(1), // one entry
    ...u16(0x0112),
    ...u16(3),
    ...u32(1),
    ...u16(value),
    0,
    0,
    ...u32(0),
  ];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const length = body.length + 2;
  return Buffer.from([0xff, 0xd8, 0xff, 0xe1, length >> 8, length & 255, ...body, 0xff, 0xd9]);
}

describe('picture orientation', () => {
  it('reads the orientation note in both byte orders', () => {
    for (const little of [true, false])
      for (const v of [1, 3, 6, 8]) expect(jpegOrientation(jpegWithOrientation(v, little))).toBe(v);
  });

  it('treats a picture with no note, or a damaged one, as upright', () => {
    expect(jpegOrientation(jpeg())).toBe(1);
    expect(jpegOrientation(png())).toBe(1);
    expect(jpegOrientation(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 4]))).toBe(1);
  });

  // A 3 wide, 2 high picture. Each pixel is 4 bytes holding its own number, so we can see where it went.
  const grid = (w: number, h: number) => {
    const data = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i += 1) data.writeUInt32LE(i + 1, i * 4);
    return { data, width: w, height: h };
  };
  const rows = (b: { data: Buffer; width: number; height: number }) =>
    Array.from({ length: b.height }, (_, y) =>
      Array.from({ length: b.width }, (_, x) => b.data.readUInt32LE((y * b.width + x) * 4)),
    );

  it('turns the pixels the way the note says', () => {
    // 1 2 3
    // 4 5 6
    const src = grid(3, 2);
    expect(rows(orientBitmap(src, 1))).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
    expect(rows(orientBitmap(src, 2))).toEqual([
      [3, 2, 1],
      [6, 5, 4],
    ]);
    expect(rows(orientBitmap(src, 3))).toEqual([
      [6, 5, 4],
      [3, 2, 1],
    ]);
    expect(rows(orientBitmap(src, 4))).toEqual([
      [4, 5, 6],
      [1, 2, 3],
    ]);
    expect(rows(orientBitmap(src, 5))).toEqual([
      [1, 4],
      [2, 5],
      [3, 6],
    ]);
    // 6: turn a quarter clockwise. The left column becomes the top row, read bottom to top.
    expect(rows(orientBitmap(src, 6))).toEqual([
      [4, 1],
      [5, 2],
      [6, 3],
    ]);
    expect(rows(orientBitmap(src, 7))).toEqual([
      [6, 3],
      [5, 2],
      [4, 1],
    ]);
    // 8: a quarter anticlockwise.
    expect(rows(orientBitmap(src, 8))).toEqual([
      [3, 6],
      [2, 5],
      [1, 4],
    ]);
  });
});

async function photoRig() {
  const rig = await makeBackendRig();
  const saved = rig.requirements.saveChanges({ values: newBuyerValues() });
  await rig.settle();
  const req = rig.cache.get('requirements', saved.id);
  if (!req) throw new Error('record missing');
  return { ...rig, req };
}

describe('adding photos', () => {
  it('adds JPG and PNG pictures with a caption from the file name, at once, before any upload', async () => {
    const rig = await photoRig();
    const res = rig.photos.add(rig.req.id, [
      { name: 'Front view.jpg', data: jpeg() },
      { name: 'Entrance.png', data: png() },
    ]);
    expect(res.skipped).toEqual([]);
    expect(res.added.map((p) => [p.caption, p.status])).toEqual([
      ['Front view', 'waiting'],
      ['Entrance', 'waiting'],
    ]);
    // The files are on this PC straight away, so the photo can be shown before the upload.
    for (const p of res.added) expect(rig.photoStore.has(p.id)).toBe(true);
    expect(rig.photos.list(rig.req.id).map((p) => p.position)).toEqual([0, 1]);
  });

  it('refuses a file that is not a picture, an empty one, one over 10 MB, and one it cannot read', async () => {
    const rig = await photoRig();
    const res = rig.photos.add(rig.req.id, [
      { name: 'notes.jpg', data: Buffer.from('this is text, renamed') },
      { name: 'empty.jpg', data: Buffer.alloc(0) },
      { name: 'huge.jpg', data: jpeg(maxPhotoBytes) },
      { name: 'locked.jpg', error: 'This file could not be read.' },
    ]);
    expect(res.added).toEqual([]);
    expect(res.skipped.map((s) => s.reason)).toEqual([
      'Only JPG and PNG pictures can be added.',
      'This file is empty.',
      'This photo is larger than 10 MB.',
      'This file could not be read.',
    ]);
    expect(rig.photos.list(rig.req.id)).toEqual([]);
    expect(rig.photoStore.entries()).toEqual([]);
  });

  it('stops at 10 photos for a record', async () => {
    const rig = await photoRig();
    const files = Array.from({ length: 12 }, (_, i) => ({ name: `p${i}.jpg`, data: jpeg(8 + i) }));
    const res = rig.photos.add(rig.req.id, files);
    expect(res.added).toHaveLength(10);
    expect(res.skipped).toHaveLength(2);
    expect(res.skipped[0]?.reason).toContain('up to 10');
    expect(rig.photos.add(rig.req.id, [{ name: 'one more.jpg', data: jpeg() }]).added).toEqual([]);
  });

  it('does not add to a requirement that is gone', async () => {
    const rig = await photoRig();
    rig.requirements.softDelete(rig.req.id);
    expect(() => rig.photos.add(rig.req.id, [{ name: 'a.jpg', data: jpeg() }])).toThrow(/no longer exists/);
  });
});

describe('uploading photos', () => {
  it('uploads the picture and its thumbnail to Photos/<record number>/ and marks the photo ready', async () => {
    const rig = await photoRig();
    const { added } = rig.photos.add(rig.req.id, [{ name: 'Front view.jpg', data: jpeg() }]);
    const id = added[0]?.id ?? '';
    await rig.settle();

    const stored = rig.cache.get('photos', id);
    expect(stored?.driveFileId).toContain(
      `Photos/${rig.cache.get('requirements', rig.req.id)?.number}/${id}.jpg`,
    );
    expect(stored?.thumbDriveFileId).toContain(`${id}-thumb.jpg`);
    expect(stored?.version).toBe(1);
    expect(rig.photos.list(rig.req.id)[0]?.status).toBe('ready');
    expect((await rig.adapter.getFile(stored?.driveFileId ?? '')).equals(jpeg())).toBe(true);
    // The shared database holds the row, never the image.
    expect((await rig.adapter.get('photos', id))?.driveFileId).toBe(stored?.driveFileId);
  });

  it('keeps photos waiting while offline and uploads them when the connection is back', async () => {
    const rig = await photoRig();
    rig.adapter.setOffline(true);
    const { added } = rig.photos.add(rig.req.id, [{ name: 'a.jpg', data: jpeg() }]);
    await rig.settle();
    expect(rig.photos.list(rig.req.id)[0]?.status).toBe('waiting');
    expect(rig.photoStore.has(added[0]?.id ?? '')).toBe(true);

    rig.adapter.setOffline(false);
    await rig.settle();
    expect(rig.photos.list(rig.req.id)[0]?.status).toBe('ready');
  });

  it('shows a failed upload with a retry, keeps the photo queued, and uploads it on retry', async () => {
    const rig = await photoRig();
    const put = rig.adapter.putFile.bind(rig.adapter);
    let refuse = true;
    rig.adapter.putFile = async (...args) => {
      if (refuse) throw new Error('storage quota exceeded');
      return put(...args);
    };
    const { added } = rig.photos.add(rig.req.id, [{ name: 'a.jpg', data: jpeg() }]);
    await rig.settle();

    const failed = rig.photos.list(rig.req.id)[0];
    expect(failed?.status).toBe('failed');
    expect(failed?.error).toContain('will be tried again');
    expect(failed?.error).not.toContain('quota'); // no technical text for the person
    expect(rig.cache.pendingEntry('photos', added[0]?.id ?? '')).not.toBeNull();

    refuse = false;
    rig.photos.retry();
    await rig.settle();
    expect(rig.photos.list(rig.req.id)[0]?.status).toBe('ready');
    expect(rig.cache.pendingEntry('photos', added[0]?.id ?? '')).toBeNull();
  });

  it('does not upload the picture twice when only the thumbnail failed', async () => {
    const rig = await photoRig();
    const put = rig.adapter.putFile.bind(rig.adapter);
    let uploads = 0;
    let refuseThumb = true;
    rig.adapter.putFile = async (path, ...rest) => {
      if (path.endsWith('-thumb.jpg') && refuseThumb) throw new Error('boom');
      uploads += 1;
      return put(path, ...rest);
    };
    rig.photos.add(rig.req.id, [{ name: 'a.jpg', data: jpeg() }]);
    await rig.settle();
    expect(uploads).toBe(1);
    refuseThumb = false;
    rig.photos.retry();
    await rig.settle();
    expect(uploads).toBe(2); // the thumbnail only
    expect(rig.photos.list(rig.req.id)[0]?.status).toBe('ready');
  });

  it('a photo deleted before it was uploaded never reaches the shared folder', async () => {
    const rig = await photoRig();
    rig.adapter.setOffline(true);
    const { added } = rig.photos.add(rig.req.id, [{ name: 'a.jpg', data: jpeg() }]);
    rig.photos.remove(added[0]?.id ?? '');
    rig.adapter.setOffline(false);
    await rig.settle();
    expect(rig.adapter.fileIds()).toEqual([]);
    expect(rig.photos.list(rig.req.id)).toEqual([]);
  });
});

describe('changing photos', () => {
  async function withTwo() {
    const rig = await photoRig();
    const { added } = rig.photos.add(rig.req.id, [
      { name: 'Front view.jpg', data: jpeg(10) },
      { name: 'Entrance.png', data: png() },
    ]);
    await rig.settle();
    return { ...rig, a: added[0]?.id ?? '', b: added[1]?.id ?? '' };
  }

  it('edits a caption and sends it to the shared database', async () => {
    const rig = await withTwo();
    rig.photos.update({ id: rig.a, caption: '  Front, from the road  ' });
    await rig.settle();
    expect((await rig.adapter.get('photos', rig.a))?.caption).toBe('Front, from the road');
    expect(() => rig.photos.update({ id: rig.a, caption: 'x'.repeat(61) })).toThrow();
  });

  it('deletes a photo and removes its files from this PC and from the shared folder', async () => {
    const rig = await withTwo();
    const row = rig.cache.get('photos', rig.a);
    rig.photos.remove(rig.a);
    await rig.settle();
    expect(rig.photos.list(rig.req.id).map((p) => p.id)).toEqual([rig.b]);
    expect(rig.photoStore.has(rig.a)).toBe(false);
    await expect(rig.adapter.getFile(row?.driveFileId ?? '')).rejects.toThrow();
    await expect(rig.adapter.getFile(row?.thumbDriveFileId ?? '')).rejects.toThrow();
    expect((await rig.adapter.get('photos', rig.a))?.deletedAt).toBeDefined();
  });

  it('replaces a picture and keeps the caption and the place', async () => {
    const rig = await withTwo();
    const { photo } = rig.photos.replace(rig.a, { name: 'new.png', data: png() });
    await rig.settle();
    const list = rig.photos.list(rig.req.id);
    expect(list.map((p) => [p.caption, p.position])).toEqual([
      ['Front view', 0],
      ['Entrance', 1],
    ]);
    expect(list[0]?.id).toBe(photo.id);
    expect(list[0]?.id).not.toBe(rig.a);
    expect(rig.photoStore.has(rig.a)).toBe(false);
  });

  it('keeps the old picture when the replacement is not a picture', async () => {
    const rig = await withTwo();
    const res = rig.photos.replace(rig.a, { name: 'x.jpg', data: Buffer.from('text') });
    expect(res.skipped).toHaveLength(1);
    expect(res.photo.id).toBe(rig.a);
    expect(rig.photos.list(rig.req.id)).toHaveLength(2);
  });

  it('reorders, and the order reaches the shared database', async () => {
    const rig = await withTwo();
    rig.photos.reorder({ requirementId: rig.req.id, order: [rig.b, rig.a] });
    await rig.settle();
    expect(rig.photos.list(rig.req.id).map((p) => p.id)).toEqual([rig.b, rig.a]);
    expect((await rig.adapter.get('photos', rig.b))?.position).toBe(0);
    expect((await rig.adapter.get('photos', rig.a))?.position).toBe(1);
  });
});

describe('pictures on a requirement that is not shared yet', () => {
  it('holds them on this PC and turns them into photos once the record is saved', async () => {
    const rig = await makeBackendRig();
    const staged = rig.photos.stage(
      [
        { name: 'Front view.jpg', data: jpeg() },
        { name: 'Entrance.png', data: png() },
      ],
      10,
    );
    expect(staged.added.every((p) => p.staged)).toBe(true);

    const saved = rig.requirements.saveChanges({ values: newBuyerValues() });
    const result = rig.photos.attachStaged({
      requirementId: saved.id,
      photos: staged.added.map((p) => ({ id: p.id, caption: p.caption })),
    });
    expect(result).toEqual({ attached: 2, failed: [] });
    await rig.settle();
    expect(rig.photos.list(saved.id).map((p) => [p.caption, p.status])).toEqual([
      ['Front view', 'ready'],
      ['Entrance', 'ready'],
    ]);
  });

  it('respects the room the form has left', () => {
    return makeBackendRig().then((rig) => {
      const res = rig.photos.stage(
        [
          { name: 'a.jpg', data: jpeg() },
          { name: 'b.jpg', data: jpeg() },
        ],
        1,
      );
      expect(res.added).toHaveLength(1);
      expect(res.skipped).toHaveLength(1);
    });
  });

  it('throws away pictures that are not wanted, but never a real photo', async () => {
    const rig = await photoRig();
    const staged = rig.photos.stage([{ name: 'a.jpg', data: jpeg() }], 10).added[0]?.id ?? '';
    const real = rig.photos.add(rig.req.id, [{ name: 'b.jpg', data: jpeg() }]).added[0]?.id ?? '';
    rig.photos.discardStaged([staged, real]);
    expect(rig.photoStore.has(staged)).toBe(false);
    expect(rig.photoStore.has(real)).toBe(true);
  });

  it('removes the pictures of a draft when the draft is discarded', async () => {
    const rig = await makeBackendRig();
    const staged = rig.photos.stage([{ name: 'a.jpg', data: jpeg() }], 10).added[0]?.id ?? '';
    const draft = rig.requirements.saveDraft({
      values: { name: 'Draft person', pendingPhotos: [{ id: staged, caption: 'a' }] },
    });
    rig.requirements.discardDraft(draft.id);
    expect(rig.photoStore.has(staged)).toBe(false);
  });

  it('cleans up old pictures nobody wants, and keeps the ones a draft still lists', async () => {
    const rig = await makeBackendRig();
    const kept = rig.photos.stage([{ name: 'a.jpg', data: jpeg() }], 10).added[0]?.id ?? '';
    const lost = rig.photos.stage([{ name: 'b.jpg', data: jpeg() }], 10).added[0]?.id ?? '';
    rig.requirements.saveDraft({ values: { name: 'Draft', pendingPhotos: [{ id: kept, caption: 'a' }] } });
    rig.photos.sweep();
    expect(rig.photoStore.has(lost)).toBe(true); // too new to remove
    const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    for (const name of readdirSync(rig.photoStore.dir)) utimesSync(join(rig.photoStore.dir, name), old, old);
    rig.photos.sweep();
    expect(rig.photoStore.has(kept)).toBe(true);
    expect(rig.photoStore.has(lost)).toBe(false);
  });
});

describe('showing a picture', () => {
  it('serves the picture and the thumbnail from this PC as data URLs', async () => {
    const rig = await photoRig();
    const id = rig.photos.add(rig.req.id, [{ name: 'a.png', data: png() }]).added[0]?.id ?? '';
    const view = await rig.photos.image(id, 'view');
    expect(view.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect((await rig.photos.image(id, 'thumb')).dataUrl.startsWith('data:image/')).toBe(true);
  });

  it('downloads a picture another computer added, keeps it, and then works offline', async () => {
    const rig = await photoRig();
    // Another computer put a photo in the shared database and its picture in the shared folder.
    const { fileId } = await rig.adapter.putFile('Photos/YR-0900/x.jpg', jpeg(20), 'image/jpeg');
    await rig.adapter.create('photos', {
      id: '01J1REMOTEPHOTO00000000001',
      createdAt: '2026-12-22T10:00:00.000Z',
      updatedAt: '2026-12-22T10:00:00.000Z',
      updatedBy: 'u-arun',
      requirementId: rig.req.id,
      caption: 'From Arun',
      driveFileId: fileId,
      position: 5,
    });
    await rig.settle();
    expect(rig.photos.list(rig.req.id).map((p) => p.caption)).toEqual(['From Arun']);

    rig.adapter.setOffline(true);
    await expect(rig.photos.image('01J1REMOTEPHOTO00000000001', 'view')).rejects.toMatchObject({
      code: 'OFFLINE',
    });
    rig.adapter.setOffline(false);
    await rig.photos.image('01J1REMOTEPHOTO00000000001', 'view');
    rig.adapter.setOffline(true);
    await expect(rig.photos.image('01J1REMOTEPHOTO00000000001', 'view')).resolves.toBeDefined();
  });

  it('says so for a photo that is gone', async () => {
    const rig = await photoRig();
    await expect(rig.photos.image('01J1NOSUCHPHOTO0000000000', 'view')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('purging a record', () => {
  it('removes its photos from the shared folder and from this PC after 30 days', async () => {
    const rig = await photoRig();
    rig.session.switchDemoUser('u-priya');
    const id = rig.photos.add(rig.req.id, [{ name: 'a.jpg', data: jpeg() }]).added[0]?.id ?? '';
    await rig.settle();
    rig.requirements.softDelete(rig.req.id);
    await rig.settle();
    rig.advanceDays(31);
    const admin = rig.session.users().find((u) => u.role === 'admin');
    if (admin) rig.session.switchDemoUser(admin.id);
    expect(await rig.requirements.purgeExpired()).toBe(1);
    expect(rig.photoStore.has(id)).toBe(false);
    expect(rig.adapter.fileIds()).toEqual([]);
  });
});

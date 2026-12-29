import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { withOrientation } from '../unit/helpers/exif';
import { target } from './target';

let dataDir: string;
const apps: ElectronApplication[] = [];

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'yogyatha-e2e-photos-'));
});
test.afterEach(async () => {
  for (const app of apps.splice(0)) await app.close().catch(() => undefined);
  rmSync(dataDir, { recursive: true, force: true });
});

/** Starts the built app. `pick` is what the file picker "chooses", because a test cannot click a system dialog. */
async function launch(pick: string[] = []) {
  const app = await electron.launch({
    ...target,
    env: { ...process.env, YOGYATHA_USER_DATA: dataDir, YOGYATHA_TEST_PICK_PHOTOS: pick.join('|') },
  });
  apps.push(app);
  const win = await app.firstWindow();
  await expect(win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible();
  return { app, win };
}

/** Real PNG and JPEG files, drawn by Electron itself: left half red, right half blue. */
async function makePictures(app: ElectronApplication) {
  const made = await app.evaluate(({ nativeImage }) => {
    const draw = (w: number, h: number) => {
      const bgra = Buffer.alloc(w * h * 4);
      for (let y = 0; y < h; y += 1)
        for (let x = 0; x < w; x += 1) {
          const i = (y * w + x) * 4;
          const red = x < w / 2;
          bgra[i] = red ? 20 : 220; // blue
          bgra[i + 1] = 20; // green
          bgra[i + 2] = red ? 220 : 20; // red
          bgra[i + 3] = 255;
        }
      return nativeImage.createFromBitmap(bgra, { width: w, height: h });
    };
    return {
      png: draw(600, 400).toPNG().toString('base64'),
      jpg: draw(400, 200).toJPEG(92).toString('base64'),
    };
  });
  const dir = join(dataDir, 'pictures');
  mkdirSync(dir, { recursive: true });
  const paths = {
    png: join(dir, 'Front view.png'),
    plain: join(dir, 'Entrance.jpg'),
    turned: join(dir, 'Phone shot.jpg'),
    notAPicture: join(dir, 'notes.jpg'),
  };
  writeFileSync(paths.png, Buffer.from(made.png, 'base64'));
  writeFileSync(paths.plain, Buffer.from(made.jpg, 'base64'));
  // The way a phone saves a picture taken upright: the pixels lie on their side and a note says "turn it".
  writeFileSync(paths.turned, withOrientation(Buffer.from(made.jpg, 'base64'), 6));
  writeFileSync(paths.notAPicture, 'this is text with a picture name');
  return paths;
}

async function openRecord(win: Page, search: string) {
  const list = await win.evaluate((s) => window.api.requirements.list({ search: s }), search);
  const id = list.ok ? list.data[0]?.id : undefined;
  if (!id) throw new Error(`no record for ${search}`);
  await win.evaluate((x) => (window.location.hash = `#/requirement/${x}`), id);
  await expect(win.getByRole('radiogroup', { name: 'This is for' })).toBeVisible();
  return id;
}

/** The colour of the picture at a place, read back from the thumbnail on screen. */
const colourAt = (win: Page, label: string, xFraction: number, yFraction: number) =>
  win.evaluate(
    ({ label, xf, yf }) => {
      const img = document.querySelector<HTMLImageElement>(`button[aria-label="${label}"] img`);
      if (!img) throw new Error('no thumbnail');
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(img, 0, 0);
      const [r = 0, , b = 0] = ctx.getImageData(
        Math.floor(canvas.width * xf),
        Math.floor(canvas.height * yf),
        1,
        1,
      ).data;
      return {
        red: r > 150 && b < 100,
        blue: b > 150 && r < 100,
        size: [img.naturalWidth, img.naturalHeight],
      };
    },
    { label, xf: xFraction, yf: yFraction },
  );

test('photos: add from the picker, real thumbnails, viewer, edit, reorder, delete, and they survive a restart', async () => {
  // The first launch only draws the pictures. The next ones pick them.
  const drawing = await launch();
  const pics = await makePictures(drawing.app);
  await drawing.app.close();
  apps.length = 0;

  const first = await launch([pics.png, pics.plain, pics.turned, pics.notAPicture]);
  const win = first.win;
  await openRecord(win, 'YR-0148');
  await expect(win.getByRole('button', { name: 'View photos' })).toBeDisabled();

  await win.getByRole('button', { name: 'Add photos' }).click();
  // A file that is not a picture is left out, with the reason. The three pictures are in.
  await expect(win.getByText(/notes\.jpg: Only JPG and PNG pictures can be added\./)).toBeVisible();
  await expect(win.getByRole('button', { name: 'Photo: Front view' })).toBeVisible();
  await expect(win.getByRole('button', { name: 'Photo: Entrance' })).toBeVisible();
  // The form shows two. The third is in the viewer.
  await expect(win.getByRole('button', { name: 'Photo: Phone shot' })).toHaveCount(0);

  // Thumbnails are real: made by the main process at the box shape, from the picture's own pixels.
  await expect(win.locator('button[aria-label="Photo: Front view"] img')).toBeVisible();
  const png = await colourAt(win, 'Photo: Front view', 0.2, 0.5);
  expect(png.size).toEqual([312, 208]);
  expect(png.red).toBe(true);
  expect((await colourAt(win, 'Photo: Front view', 0.8, 0.5)).blue).toBe(true);

  await win.screenshot({ path: '.shots/1A-photos-row.png' });

  // The viewer: large photo, strip, caption and place.
  await win.getByRole('button', { name: 'View photos' }).click();
  const viewer = win.getByRole('dialog', { name: 'Photos for Karthik Raman' });
  await expect(viewer.getByText('Photo 1 of 3')).toBeVisible();
  await expect(viewer.locator('img').first()).toBeVisible();
  await viewer.getByRole('button', { name: /Show photo 3/ }).click();
  await expect(viewer.getByText('Phone shot')).toBeVisible();
  // The phone picture lies on its side in the file. In the viewer the browser turns it by the note,
  // and the thumbnail was turned the same way: the red half is on top.
  const turned = await win.evaluate(async () => {
    const res = await window.api.requirements.list({ search: 'YR-0148' });
    const id = res.ok ? res.data[0]?.id : '';
    const photos = await window.api.photos.list(id ?? '');
    const thumb = photos.ok ? await window.api.photos.image(photos.data[2]?.id ?? '', 'thumb') : null;
    return thumb?.ok ? thumb.data.dataUrl : '';
  });
  const sampled = await win.evaluate(async (url) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx?.drawImage(img, 0, 0);
    const top = ctx?.getImageData(canvas.width / 2, 20, 1, 1).data ?? [];
    const bottom = ctx?.getImageData(canvas.width / 2, canvas.height - 20, 1, 1).data ?? [];
    return {
      size: [img.naturalWidth, img.naturalHeight],
      topRed: (top[0] ?? 0) > 150,
      bottomBlue: (bottom[2] ?? 0) > 150,
    };
  }, turned);
  expect(sampled).toEqual({ size: [312, 208], topRed: true, bottomBlue: true });

  await win.screenshot({ path: '.shots/9-photo-viewer.png' });

  // Reorder with the keyboard: Alt and the left arrow moves the third photo up one place.
  await viewer.getByRole('button', { name: /Show photo 3/ }).press('Alt+ArrowLeft');
  await expect
    .poll(async () => {
      const r = await win.evaluate(async () => {
        const list = await window.api.requirements.list({ search: 'YR-0148' });
        const photos = await window.api.photos.list(list.ok ? (list.data[0]?.id ?? '') : '');
        return photos.ok ? photos.data.map((p) => p.caption) : [];
      });
      return r.join(',');
    })
    .toBe('Front view,Phone shot,Entrance');
  await viewer.getByRole('button', { name: 'Close' }).click();

  // Edit a caption from the form.
  await win.getByRole('button', { name: 'Edit photo Phone shot' }).click();
  await win.getByRole('textbox', { name: 'Caption' }).fill('Lobby');
  await win.getByRole('dialog', { name: 'Edit photo' }).getByRole('button', { name: 'Save' }).click();

  // Wait for the upload to the shared database, then close the app.
  await expect(win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible();
  await expect
    .poll(async () => {
      const r = await win.evaluate(async () => {
        const list = await window.api.requirements.list({ search: 'YR-0148' });
        const photos = await window.api.photos.list(list.ok ? (list.data[0]?.id ?? '') : '');
        return photos.ok ? photos.data.map((p) => p.status).join(',') : '';
      });
      return r;
    })
    .toBe('ready,ready,ready');
  await first.app.close();
  apps.length = 0;

  // After a restart the photos are all there, in the same order, with their thumbnails.
  const second = await launch();
  await openRecord(second.win, 'YR-0148');
  await expect(second.win.getByRole('button', { name: 'Photo: Front view' })).toBeVisible();
  await expect(second.win.getByRole('button', { name: 'Photo: Lobby' })).toBeVisible();
  expect((await colourAt(second.win, 'Photo: Front view', 0.2, 0.5)).red).toBe(true);
  await second.win.getByRole('button', { name: 'View photos' }).click();
  const again = second.win.getByRole('dialog', { name: 'Photos for Karthik Raman' });
  await expect(again.getByText('Photo 1 of 3')).toBeVisible();
  await again.getByRole('button', { name: /Show photo 3/ }).click();
  await expect(again.getByText('Entrance')).toBeVisible();

  // Delete the last one with the confirmation.
  await again.getByRole('button', { name: 'Delete' }).click();
  await second.win
    .getByRole('dialog', { name: 'Delete this photo?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(again.getByText('Photo 2 of 2')).toBeVisible();
});

test('photos on a new requirement are kept with the draft and become photos when it is shared', async () => {
  const drawing = await launch();
  const pics = await makePictures(drawing.app);
  await drawing.app.close();
  apps.length = 0;

  const { win } = await launch([pics.png]);
  await win.getByRole('button', { name: 'New requirement' }).click();
  await expect(win.getByText('Drop photos here')).toBeVisible();
  // Fill the form first: leaving the Location box (which starts focused) can show its error and move the page.
  await win.getByRole('textbox', { name: 'Name' }).fill('Photo Person');
  await win.getByRole('combobox', { name: 'Location' }).fill('Velachery');
  await win.getByRole('textbox', { name: 'Contact', exact: true }).fill('98400 00777');
  await win.getByRole('combobox', { name: 'Property type' }).selectOption('apartment');
  await win.getByRole('textbox', { name: 'Budget' }).fill('90L to 1.1cr');
  await win.getByRole('button', { name: 'Add photos' }).click();
  await expect(win.getByRole('button', { name: 'Photo: Front view' })).toBeVisible();
  await expect(win.getByRole('button', { name: 'View photos' })).toBeEnabled();
  await win.getByRole('button', { name: 'Save changes' }).click();
  await expect(win.getByRole('heading', { level: 1, name: 'Photo Person' })).toBeVisible();
  await expect(win.getByRole('button', { name: 'Photo: Front view' })).toBeVisible();
  const photos = await win.evaluate(async () => {
    const list = await window.api.requirements.list({ search: 'Photo Person' });
    const res = await window.api.photos.list(list.ok ? (list.data[0]?.id ?? '') : '');
    return res.ok ? res.data.map((p) => [p.caption, p.status]) : [];
  });
  expect(photos[0]?.[0]).toBe('Front view');
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RequirementScreen } from '../../src/renderer/screens/requirement/RequirementScreen';
import { demoStaff } from '../../src/renderer/state/session';
import { installFakeApi } from './fakeApi';
import { makeBackendRig } from './helpers';

afterEach(cleanup);

const jpeg = (n = 16) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 5)]);

/** Opens Karthik Raman (YR-0148) with two photos, or a new empty requirement. */
async function open(withPhotos: boolean | 'new' | 'none' = true) {
  const rig = await makeBackendRig('u-priya');
  const fake = installFakeApi(rig);
  const navigate = vi.fn();
  const requirement = withPhotos === 'new' ? undefined : rig.requirements.list({ search: 'YR-0148' })[0];
  if (requirement && withPhotos === true)
    rig.photos.add(requirement.id, [
      { name: 'Front view.jpg', data: jpeg(10) },
      { name: 'Entrance.jpg', data: jpeg(11) },
    ]);
  render(<RequirementScreen id={requirement?.id} me={demoStaff} navigate={navigate} />);
  await screen.findByRole('radiogroup', { name: 'This is for' });
  return { rig, ...fake, navigate, requirement };
}

describe('Photos on the form (1A and 7)', () => {
  it('shows up to two thumbnails with the caption, edit and delete icons, and the two buttons', async () => {
    await open();
    expect(await screen.findByRole('button', { name: 'Photo: Front view' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Photo: Entrance' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit photo Front view' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete photo Entrance' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add photos' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'View photos' })).toBeEnabled();
    // The picture itself is drawn from the main process once it arrives.
    await waitFor(() => expect(document.querySelectorAll('img[src^="data:image/"]').length).toBe(2));
  });

  it('a new requirement shows the dashed drop box and View photos is off until there is a photo', async () => {
    await open('new');
    expect(screen.getByText('Drop photos here')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View photos' })).toBeDisabled();
  });

  it('only shows the first two of many, and View photos reaches all of them', async () => {
    const { rig, requirement } = await open();
    rig.photos.add(requirement!.id, [{ name: 'Third.jpg', data: jpeg(12) }]);
    cleanup();
    render(<RequirementScreen id={requirement!.id} me={demoStaff} navigate={vi.fn()} />);
    await screen.findByRole('button', { name: 'Photo: Front view' });
    expect(screen.queryByRole('button', { name: 'Photo: Third' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View photos' }));
    expect(await screen.findByRole('button', { name: /Show photo 3/ })).toBeInTheDocument();
  });

  it('Add photos adds what was picked and says why a file was left out', async () => {
    const { rig, files, requirement } = await open();
    files.photos = [
      {
        name: 'Balcony.png',
        data: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)]),
      },
      { name: 'notes.jpg', data: Buffer.from('not a picture') },
    ];
    fireEvent.click(screen.getByRole('button', { name: 'Add photos' }));
    expect(
      await screen.findByText(/notes\.jpg: Only JPG and PNG pictures can be added\./),
    ).toBeInTheDocument();
    expect(rig.photos.list(requirement!.id).map((p) => p.caption)).toEqual([
      'Front view',
      'Entrance',
      'Balcony',
    ]);
  });

  it('does nothing when the picker is closed without a choice', async () => {
    const { rig, requirement } = await open();
    fireEvent.click(screen.getByRole('button', { name: 'Add photos' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(rig.photos.list(requirement!.id)).toHaveLength(2);
  });

  it('takes pictures dropped on the row', async () => {
    const { rig, requirement } = await open();
    const file = new File([new Uint8Array(jpeg(20))], 'Dropped.jpg', { type: 'image/jpeg' });
    Object.defineProperty(file, 'arrayBuffer', {
      value: () => Promise.resolve(new Uint8Array(jpeg(20)).buffer),
    });
    const target = screen.getByTestId('photo-drop');
    fireEvent.dragOver(target, { dataTransfer: { types: ['Files'], files: [file] } });
    fireEvent.drop(target, { dataTransfer: { types: ['Files'], files: [file] } });
    await waitFor(() => expect(rig.photos.list(requirement!.id)).toHaveLength(3));
    expect(rig.photos.list(requirement!.id)[2]?.caption).toBe('Dropped');
  });

  it('refuses a dropped picture over 10 MB without sending it', async () => {
    const { rig, requirement } = await open();
    const big = new File(['x'], 'Huge.jpg', { type: 'image/jpeg' });
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
    fireEvent.drop(screen.getByTestId('photo-drop'), { dataTransfer: { types: ['Files'], files: [big] } });
    expect(await screen.findByText(/Huge\.jpg: This photo is larger than 10 MB\./)).toBeInTheDocument();
    expect(rig.photos.list(requirement!.id)).toHaveLength(2);
  });

  it('edits a caption', async () => {
    const { rig, requirement } = await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit photo Front view' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit photo' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Caption' }), {
      target: { value: 'Seen from the road' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(rig.photos.list(requirement!.id)[0]?.caption).toBe('Seen from the road'));
    expect(await screen.findByRole('button', { name: 'Photo: Seen from the road' })).toBeInTheDocument();
  });

  it('replaces a picture from the edit dialog and keeps the caption', async () => {
    const { rig, files, requirement } = await open();
    const before = rig.photos.list(requirement!.id)[0]!.id;
    files.photos = [{ name: 'other.jpg', data: jpeg(30) }];
    fireEvent.click(await screen.findByRole('button', { name: 'Edit photo Front view' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit photo' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace photo' }));
    await waitFor(() => expect(rig.photos.list(requirement!.id)[0]?.id).not.toBe(before));
    expect(rig.photos.list(requirement!.id)[0]?.caption).toBe('Front view');
  });

  it('asks before it deletes a photo', async () => {
    const { rig, requirement } = await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete photo Front view' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete this photo?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(rig.photos.list(requirement!.id)).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Delete photo Front view' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Delete this photo?' })).getByRole('button', {
        name: 'Delete',
      }),
    );
    await waitFor(() => expect(rig.photos.list(requirement!.id).map((p) => p.caption)).toEqual(['Entrance']));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Photo: Front view' })).not.toBeInTheDocument(),
    );
  });

  it('shows "Waiting to upload" while offline and a Retry after a refused upload', async () => {
    const { rig, requirement } = await open('none');
    rig.adapter.setOffline(true);
    rig.photos.add(requirement!.id, [{ name: 'Late.jpg', data: jpeg(40) }]);
    cleanup();
    render(<RequirementScreen id={requirement!.id} me={demoStaff} navigate={vi.fn()} />);
    await screen.findByRole('button', { name: 'Photo: Late' });
    expect(screen.getByText('Waiting to upload')).toBeInTheDocument();
    rig.adapter.setOffline(false);
    await rig.settle();
    await waitFor(() => expect(screen.queryByText('Waiting to upload')).not.toBeInTheDocument(), {
      timeout: 5000,
    });
  });

  it('a refused upload says so and Retry sends it again', async () => {
    const { rig, requirement } = await open('none');
    const put = rig.adapter.putFile.bind(rig.adapter);
    let refuse = true;
    rig.adapter.putFile = async (...a) => {
      if (refuse) throw new Error('refused');
      return put(...a);
    };
    rig.photos.add(requirement!.id, [{ name: 'Late.jpg', data: jpeg(40) }]);
    await rig.settle();
    cleanup();
    render(<RequirementScreen id={requirement!.id} me={demoStaff} navigate={vi.fn()} />);
    expect(await screen.findByText(/Upload failed\. It will be tried again\./)).toBeInTheDocument();
    refuse = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(rig.photos.list(requirement!.id).every((p) => p.status === 'ready')).toBe(true),
    );
  });
});

describe('The photo viewer (9)', () => {
  it('opens on the first photo with its caption, its place, and the three buttons', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'View photos' }));
    const viewer = await screen.findByRole('dialog', { name: 'Photos for Karthik Raman' });
    expect(within(viewer).getByText('Front view')).toBeInTheDocument();
    expect(within(viewer).getByText('Photo 1 of 2')).toBeInTheDocument();
    expect(within(viewer).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(within(viewer).getByRole('button', { name: 'Replace' })).toBeInTheDocument();
    expect(within(viewer).getByRole('button', { name: 'Add photos' })).toBeInTheDocument();
    expect(within(viewer).getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(within(viewer).getByRole('button', { name: /Show photo 1/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('opens on the photo that was clicked, and picking a thumbnail changes the large photo', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Photo: Entrance' }));
    const viewer = await screen.findByRole('dialog', { name: 'Photos for Karthik Raman' });
    expect(within(viewer).getByText('Photo 2 of 2')).toBeInTheDocument();
    fireEvent.click(within(viewer).getByRole('button', { name: /Show photo 1/ }));
    expect(within(viewer).getByText('Photo 1 of 2')).toBeInTheDocument();
    expect(within(viewer).getByText('Front view')).toBeInTheDocument();
  });

  it('the arrow keys move between thumbnails, and Alt with an arrow changes the order', async () => {
    const { rig, requirement } = await open();
    fireEvent.click(await screen.findByRole('button', { name: 'View photos' }));
    const viewer = await screen.findByRole('dialog', { name: 'Photos for Karthik Raman' });
    const first = within(viewer).getByRole('button', { name: /Show photo 1/ });
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(within(viewer).getByText('Photo 2 of 2')).toBeInTheDocument();

    fireEvent.keyDown(within(viewer).getByRole('button', { name: /Show photo 2/ }), {
      key: 'ArrowLeft',
      altKey: true,
    });
    await waitFor(() =>
      expect(rig.photos.list(requirement!.id).map((p) => p.caption)).toEqual(['Entrance', 'Front view']),
    );
    expect(await within(viewer).findByText('Moved to place 1 of 2')).toBeInTheDocument();
  });

  it('Delete asks first, then moves on to the next photo, and the last one closes the viewer', async () => {
    const { rig, requirement } = await open();
    fireEvent.click(await screen.findByRole('button', { name: 'View photos' }));
    let viewer = await screen.findByRole('dialog', { name: 'Photos for Karthik Raman' });
    fireEvent.click(within(viewer).getByRole('button', { name: 'Delete' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Delete this photo?' })).getByRole('button', {
        name: 'Delete',
      }),
    );
    await waitFor(() => expect(rig.photos.list(requirement!.id)).toHaveLength(1));
    viewer = await screen.findByRole('dialog', { name: 'Photos for Karthik Raman' });
    expect(await within(viewer).findByText('Photo 1 of 1')).toBeInTheDocument();
    expect(within(viewer).getByText('Entrance')).toBeInTheDocument();

    fireEvent.click(within(viewer).getByRole('button', { name: 'Delete' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Delete this photo?' })).getByRole('button', {
        name: 'Delete',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Photos for Karthik Raman' })).not.toBeInTheDocument(),
    );
    expect(rig.photos.list(requirement!.id)).toHaveLength(0);
  });

  it('Replace and Add photos work from the viewer', async () => {
    const { rig, files, requirement } = await open();
    fireEvent.click(await screen.findByRole('button', { name: 'View photos' }));
    const viewer = await screen.findByRole('dialog', { name: 'Photos for Karthik Raman' });
    const first = rig.photos.list(requirement!.id)[0]!.id;
    files.photos = [{ name: 'Replacement.jpg', data: jpeg(50) }];
    fireEvent.click(within(viewer).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(rig.photos.list(requirement!.id)[0]?.id).not.toBe(first));

    files.photos = [{ name: 'Added.jpg', data: jpeg(60) }];
    fireEvent.click(within(viewer).getByRole('button', { name: 'Add photos' }));
    await waitFor(() => expect(rig.photos.list(requirement!.id)).toHaveLength(3));
    expect(await within(viewer).findByText('Photo 1 of 3')).toBeInTheDocument();
  });

  it('Close shuts the viewer', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'View photos' }));
    const viewer = await screen.findByRole('dialog', { name: 'Photos for Karthik Raman' });
    fireEvent.click(within(viewer).getByRole('button', { name: 'Close' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Photos for Karthik Raman' })).not.toBeInTheDocument(),
    );
  });
});

describe('Photos on a requirement that is not shared yet', () => {
  const fill = () => {
    const type = (name: string, value: string) =>
      fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
    type('Name', 'Rajesh Kumar');
    fireEvent.change(screen.getByRole('combobox', { name: 'Location' }), { target: { value: 'Velachery' } });
    type('Contact', '98400 00999');
    fireEvent.change(screen.getByRole('combobox', { name: 'Property type' }), {
      target: { value: 'apartment' },
    });
    type('Budget', '90L to 1.1cr');
  };

  it('keeps the pictures with the form and makes them photos when Save changes shares the record', async () => {
    const { rig, files, navigate } = await open('new');
    fill();
    files.photos = [
      { name: 'Plot.jpg', data: jpeg(10) },
      { name: 'Road.jpg', data: jpeg(11) },
    ];
    fireEvent.click(screen.getByRole('button', { name: 'Add photos' }));
    expect(await screen.findByRole('button', { name: 'Photo: Plot' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View photos' })).toBeEnabled();
    // Nothing is a photo of a record yet.
    expect(rig.cache.list('photos')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    const created = rig.requirements.list({ search: 'Rajesh' })[0]!;
    await waitFor(() => expect(rig.photos.list(created.id).map((p) => p.caption)).toEqual(['Plot', 'Road']));
  });

  it('Save keeps the pictures in the draft, and they are there when the draft is opened again', async () => {
    const { rig, files, navigate } = await open('new');
    files.photos = [{ name: 'Plot.jpg', data: jpeg(10) }];
    fireEvent.click(screen.getByRole('button', { name: 'Add photos' }));
    await screen.findByRole('button', { name: 'Photo: Plot' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    const draftId = rig.requirements.drafts()[0]!.id;
    expect(rig.cache.list('photos')).toHaveLength(0);

    cleanup();
    render(<RequirementScreen id={draftId} me={demoStaff} navigate={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'Photo: Plot' })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll('img[src^="data:image/"]').length).toBe(1));
  });

  it('deleting a picture on the form throws its file away', async () => {
    const { rig, files } = await open('new');
    files.photos = [{ name: 'Plot.jpg', data: jpeg(10) }];
    fireEvent.click(screen.getByRole('button', { name: 'Add photos' }));
    await screen.findByRole('button', { name: 'Photo: Plot' });
    expect(rig.photoStore.entries()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Delete photo Plot' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Delete this photo?' })).getByRole('button', {
        name: 'Delete',
      }),
    );
    await waitFor(() => expect(rig.photoStore.entries()).toHaveLength(0));
    expect(screen.queryByRole('button', { name: 'Photo: Plot' })).not.toBeInTheDocument();
  });
});

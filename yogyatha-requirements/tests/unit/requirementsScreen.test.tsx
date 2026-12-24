// @vitest-environment jsdom
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ExcelJS from 'exceljs';
import { RequirementsScreen } from '../../src/renderer/screens/requirements/RequirementsScreen';
import type { PhotoRef } from '../../src/shared/types';
import { demoAdmin, demoStaff } from '../../src/renderer/state/session';
import { installFakeApi } from './fakeApi';
import { addManyRecords, makeBackendRig, newBuyerValues } from './helpers';

afterEach(cleanup);

async function openList(admin = false, prepare?: (rig: Awaited<ReturnType<typeof makeBackendRig>>) => void) {
  const rig = await makeBackendRig(admin ? 'u-admin' : 'u-priya');
  // Keep new changes on this PC, so the outbox can be read.
  rig.adapter.setOffline(true);
  prepare?.(rig);
  const fake = installFakeApi(rig);
  const navigate = vi.fn();
  const view = render(<RequirementsScreen me={admin ? demoAdmin : demoStaff} navigate={navigate} />);
  await screen.findByRole('table', { name: 'Requirements' });
  return { rig, ...fake, navigate, view };
}

const dataRows = () =>
  within(screen.getByRole('table', { name: 'Requirements' }))
    .getAllByRole('row')
    .filter((r) => r.getAttribute('aria-hidden') !== 'true')
    .slice(1);
const rowFor = (name: string) => {
  const row = dataRows().find((r) => within(r).queryByText(name));
  if (!row) throw new Error(`no row for ${name}`);
  return row;
};
const slow = { timeout: 8000 }; // reading a real .xlsx file takes longer when other tests share the CPU
const footer = () => screen.getByText(/^Showing \d+ of \d+\./).textContent ?? '';

describe('Requirements list (screen 2)', () => {
  it('shows the page header, the filters and the rows from the design', async () => {
    const { rig } = await openList();
    const total = rig.requirements.count();
    expect(screen.getByRole('heading', { level: 1, name: 'Requirements' })).toBeInTheDocument();
    expect(screen.getByText(`${total} records in the shared database`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import from Excel' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Any property type' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Any location' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Any stage' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search requirements' })).toHaveAttribute(
      'placeholder',
      'Name, number or area',
    );

    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual([
      'Name',
      'Party',
      'Requirement',
      'Location',
      'Contact',
      'Stage',
      'Handled by',
      'Actions',
    ]);

    // The newest record is first, written as in the design.
    const first = within(dataRows()[0] as HTMLElement);
    expect(first.getByText('Lakshmi Narayanan')).toBeInTheDocument();
    expect(first.getByText('YR-0152')).toBeInTheDocument();
    expect(first.getByText('Seller')).toBeInTheDocument();
    expect(first.getByText('98400 00125')).toBeInTheDocument();
    expect(first.getByText('New')).toBeInTheDocument();
    expect(first.getByText('Arun K')).toBeInTheDocument();
    const karthik = within(rowFor('Karthik Raman'));
    expect(karthik.getByText('3 BHK apartment, ₹95 lakh to ₹1.1 crore')).toBeInTheDocument();
    expect(karthik.getByText('Site visit')).toBeInTheDocument();
    expect(karthik.getByText('Priya S')).toBeInTheDocument();
    expect(footer()).toMatch(new RegExp(`^Showing \\d+ of ${total}\\. Scroll for more\\.$`));
  });

  it('highlights the selected row', async () => {
    await openList();
    const row = rowFor('Karthik Raman');
    expect(row).toHaveAttribute('aria-selected', 'false');
    fireEvent.click(row);
    expect(rowFor('Karthik Raman')).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(rowFor('Marudham Homes'));
    expect(rowFor('Karthik Raman')).toHaveAttribute('aria-selected', 'false');
  });

  it('opens the record from View and Edit', async () => {
    const { navigate, rig } = await openList();
    const id = rig.requirements.list({ search: 'YR-0148' })[0]?.id;
    fireEvent.click(screen.getByRole('button', { name: 'View Karthik Raman' }));
    expect(navigate).toHaveBeenLastCalledWith(`/requirement/${id}`);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Karthik Raman' }));
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it('filters by party and goes back to All', async () => {
    const { rig } = await openList();
    fireEvent.click(screen.getByRole('radio', { name: 'Buyers' }));
    const buyers = rig.requirements.list({ party: 'buyer' }).length;
    await waitFor(() => expect(footer()).toContain(`of ${buyers}.`));
    expect(screen.getByRole('radio', { name: 'Buyers' })).toBeChecked();
    expect(within(rowFor('Karthik Raman')).getByText('Buyer')).toBeInTheDocument();
    expect(screen.queryByText('Lakshmi Narayanan')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'All' }));
    await waitFor(() => expect(footer()).toContain(`of ${rig.requirements.count()}.`));
  });

  it('filters by property type, location and stage', async () => {
    const { rig } = await openList();
    const choose = (name: string, label: string) => {
      const select = screen.getByRole('combobox', { name }) as HTMLSelectElement;
      const option = within(select).getByRole('option', { name: label }) as HTMLOptionElement;
      fireEvent.change(select, { target: { value: option.value } });
    };
    choose('Any stage', 'Site visit');
    const stageCount = rig.requirements.list({ stage: 'siteVisit' }).length;
    await waitFor(() => expect(footer()).toContain(`of ${stageCount}.`));

    choose('Any location', 'Velachery, Chennai');
    const area = rig.lists.options('areas').find((o) => o.label === 'Velachery, Chennai');
    const both = rig.requirements.list({ stage: 'siteVisit', locationId: area?.id }).length;
    await waitFor(() => expect(footer()).toContain(`of ${both}.`));
    expect(both).toBeGreaterThan(0);
    expect(both).toBeLessThan(stageCount);

    choose('Any property type', 'Apartment');
    const three = rig.requirements.list({
      stage: 'siteVisit',
      locationId: area?.id,
      propertyType: 'apartment',
    });
    await waitFor(() => expect(footer()).toContain(`of ${three.length}.`));
  });

  it('searches name, number and area after a short pause', async () => {
    const { rig } = await openList();
    const box = screen.getByRole('searchbox', { name: 'Search requirements' });
    fireEvent.change(box, { target: { value: 'karthik' } });
    await waitFor(() => expect(dataRows()).toHaveLength(1));
    expect(within(dataRows()[0] as HTMLElement).getByText('YR-0148')).toBeInTheDocument();

    fireEvent.change(box, { target: { value: 'YR-0150' } });
    await waitFor(() => expect(screen.getByText('Farida Begum')).toBeInTheDocument());
    expect(dataRows()).toHaveLength(1);

    fireEvent.change(box, { target: { value: 'Velachery' } });
    const n = rig.requirements.list({ search: 'Velachery' }).length;
    await waitFor(() => expect(footer()).toContain(`of ${n}.`));
  });

  it('says nothing matches, and Clear filters brings the list back', async () => {
    const { rig } = await openList();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search requirements' }), {
      target: { value: 'zzzz' },
    });
    expect(await screen.findByText('No requirements match')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(screen.queryByText('No requirements match')).not.toBeInTheDocument());
    expect(screen.getByRole('searchbox', { name: 'Search requirements' })).toHaveValue('');
    await waitFor(() => expect(footer()).toContain(`of ${rig.requirements.count()}.`));
  });

  it('shows an empty state with a way to add the first requirement', async () => {
    const rig = await makeBackendRig();
    for (const r of rig.cache.list('requirements')) rig.cache.removeRecord('requirements', r.id);
    installFakeApi(rig);
    const navigate = vi.fn();
    render(<RequirementsScreen me={demoStaff} navigate={navigate} />);
    expect(await screen.findByText('No requirements yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New requirement' }));
    expect(navigate).toHaveBeenCalledWith('/new');
  });

  it('shows an error with Try again when the list cannot load', async () => {
    const rig = await makeBackendRig();
    const { api } = installFakeApi(rig);
    const real = api.requirements.list;
    api.requirements.list = () => Promise.resolve({ ok: false, code: 'INTERNAL', message: 'Disk problem' });
    render(<RequirementsScreen me={demoStaff} navigate={vi.fn()} />);
    expect(await screen.findByText('The requirements could not be loaded.')).toBeInTheDocument();
    expect(screen.getByText('Disk problem')).toBeInTheDocument();
    api.requirements.list = real;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table', { name: 'Requirements' })).toBeInTheDocument();
  });
});

describe('Delete a requirement (screen 8)', () => {
  it('asks first, says what goes with the record, and keeps it when you choose Keep it', async () => {
    const { rig } = await openList();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Karthik Raman' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Karthik Raman’s requirement?' });
    expect(
      await within(dialog).findByText(
        'This removes the record and 3 call notes for everyone on the team. The MD can restore it within 30 days.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete requirement' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Karthik Raman')).toBeInTheDocument();
    expect(rig.requirements.list({ search: 'YR-0148' })).toHaveLength(1);
  });

  it('mentions photos when the record has some', async () => {
    const { rig } = await openList();
    const id = rig.requirements.list({ search: 'YR-0148' })[0]?.id ?? '';
    const now = '2026-12-20T10:00:00.000Z';
    for (const n of [1, 2]) {
      const photo: PhotoRef = {
        id: `01J2${n}`.padEnd(26, '0'),
        version: 1,
        createdAt: now,
        updatedAt: now,
        updatedBy: 'u-priya',
        requirementId: id,
        caption: '',
        driveFileId: `f${n}`,
        position: n,
      };
      rig.cache.putFromRemote('photos', photo);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Delete Karthik Raman' }));
    expect(
      await screen.findByText(
        'This removes the record, 2 photos and 3 call notes for everyone on the team. The MD can restore it within 30 days.',
      ),
    ).toBeInTheDocument();
  });

  it('deletes the record, hides it from staff and queues the delete for the shared database', async () => {
    const { rig } = await openList();
    const id = rig.requirements.list({ search: 'YR-0148' })[0]?.id ?? '';
    const total = rig.requirements.count();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Karthik Raman' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/3 call notes/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete requirement' }));

    await waitFor(() => expect(screen.queryByText('Karthik Raman')).not.toBeInTheDocument());
    expect(
      screen.getByText('Deleted Karthik Raman’s requirement. The MD can restore it within 30 days.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(footer()).toContain(`of ${total - 1}.`));
    expect(rig.requirements.list({ search: 'YR-0148' })).toHaveLength(0);
    expect(() => rig.requirements.get(id)).toThrow(/no longer exists/);
    expect(rig.cache.hasPending('requirements', id)).toBe(true);
  });

  it('shows the message and stays open when the delete fails', async () => {
    const { api } = await openList();
    api.requirements.softDelete = () => Promise.resolve({ ok: false, code: 'INTERNAL', message: 'x' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Karthik Raman' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/3 call notes/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete requirement' }));
    expect(await within(dialog).findByRole('alert', {}, slow)).toHaveTextContent(
      'The requirement could not be deleted. Try again.',
    );
    expect(screen.getByText('Karthik Raman')).toBeInTheDocument();
  });
});

describe('Restore deleted requirements (admin)', () => {
  it('is not offered to staff', async () => {
    await openList(false);
    expect(screen.queryByRole('button', { name: /^Deleted \(/ })).not.toBeInTheDocument();
  });

  it('lists deleted records with the day they go for good, and restores one', async () => {
    const { rig } = await openList(true);
    expect(screen.getByRole('button', { name: 'Deleted (0)' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Karthik Raman' }));
    const confirm = await screen.findByRole('dialog');
    await within(confirm).findByText(/3 call notes/);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete requirement' }));
    await waitFor(() => expect(screen.queryByText('Karthik Raman')).not.toBeInTheDocument());

    fireEvent.click(await screen.findByRole('button', { name: 'Deleted (1)' }));
    const dialog = await screen.findByRole('dialog', { name: 'Deleted requirements' });
    expect(await within(dialog).findByText('Karthik Raman')).toBeInTheDocument();
    expect(within(dialog).getByText('YR-0148')).toBeInTheDocument();
    expect(within(dialog).getByText(/^Deleted .* by Admin$/)).toBeInTheDocument();
    expect(within(dialog).getByText(/^Removed for good on /)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore Karthik Raman' }));
    await waitFor(() => expect(within(dialog).getByText('Nothing has been deleted.')).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(await screen.findByText('Restored Karthik Raman’s requirement.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Karthik Raman')).toBeInTheDocument());
    expect(rig.requirements.list({ search: 'YR-0148' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Deleted (0)' })).toBeInTheDocument();
  });

  it('says so when nothing is deleted', async () => {
    await openList(true);
    fireEvent.click(screen.getByRole('button', { name: 'Deleted (0)' }));
    expect(await screen.findByText('Nothing has been deleted.')).toBeInTheDocument();
  });
});

describe('20,000 requirements', () => {
  it('draws only the rows on screen and moves the window as you scroll', async () => {
    const rig = await makeBackendRig();
    addManyRecords(rig, 20_000);
    installFakeApi(rig);
    render(<RequirementsScreen me={demoStaff} navigate={vi.fn()} />);
    await screen.findByRole('table', { name: 'Requirements' });
    const total = rig.requirements.count();
    expect(total).toBeGreaterThan(20_000);
    expect(screen.getByText(`${total} records in the shared database`)).toBeInTheDocument();

    expect(dataRows().length).toBeLessThan(40);
    const firstNumber = within(dataRows()[0] as HTMLElement).getAllByText(/^YR-\d+$/)[0]?.textContent;

    const scroller = screen.getByRole('table', { name: 'Requirements' }).parentElement as HTMLElement;
    scroller.scrollTop = 58 * 10_000;
    await act(async () => {
      fireEvent.scroll(scroller);
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(dataRows().length).toBeLessThan(40);
    const later = within(dataRows()[0] as HTMLElement).getAllByText(/^YR-\d+$/)[0]?.textContent;
    expect(later).not.toBe(firstNumber);
    expect(footer()).toMatch(/^Showing 10[0-9]{3} of /);
  }, 60_000);
});

describe('Import from and export to Excel', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'yr-ui-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  async function workbook(rows: (string | number)[][]) {
    const book = new ExcelJS.Workbook();
    const ws = book.addWorksheet('Sheet1');
    rows.forEach((r) => ws.addRow(r));
    const path = join(dir, 'in.xlsx');
    await book.xlsx.writeFile(path);
    return path;
  }

  it('does nothing when the file picker is cancelled', async () => {
    await openList();
    fireEvent.click(screen.getByRole('button', { name: 'Import from Excel' }));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('matches columns, shows what is ready, imports, and saves the rejected rows', async () => {
    const { rig, files } = await openList();
    files.import = await workbook([
      ['Name', 'Party', 'Mobile', 'Area', 'Budget'],
      ['Asha Devi', 'Buyer', 9840011111, 'Adyar', '80 lakh'],
      ['Short', 'Buyer', 90030001, 'Adyar', '80 lakh'],
      ['Bala', 'Seller', 9840022222, 'Adyar', '1.2 cr'],
    ]);
    files.errors = join(dir, 'rejected.xlsx');
    const before = rig.requirements.count();

    fireEvent.click(screen.getByRole('button', { name: 'Import from Excel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import from Excel' }, slow);
    expect(within(dialog).getByText('in.xlsx, 3 rows')).toBeInTheDocument();
    // The columns are suggested from the headers.
    expect(within(dialog).getByRole('combobox', { name: 'Mobile' })).toHaveValue('2');
    expect(within(dialog).getByRole('combobox', { name: 'Location' })).toHaveValue('3');
    expect(within(dialog).getByRole('combobox', { name: 'Stage' })).toHaveValue('');
    expect(await within(dialog).findByText('2 rows are ready to import.', {}, slow)).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        '1 row has a problem and will be skipped. You can save them to fix and import again.',
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/^Row 3: Mobile number “90030001”: This number has only 8 digits/),
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Import 2 rows' }));
    expect(await within(dialog).findByText('2 requirements were added.', {}, slow)).toBeInTheDocument();
    expect(within(dialog).getByText('1 row was not imported.')).toBeInTheDocument();
    expect(rig.requirements.count()).toBe(before + 2);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save the rows not imported' }));
    expect(
      await within(dialog).findByText('Saved 1 row with the reason for each.', {}, slow),
    ).toBeInTheDocument();
    const saved = new ExcelJS.Workbook();
    await saved.xlsx.readFile(files.errors);
    expect(saved.worksheets[0]?.rowCount).toBe(2);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() =>
      expect(screen.getByText(`${before + 2} records in the shared database`)).toBeInTheDocument(),
    );
  });

  it('blocks the import until every required field has a column', async () => {
    const { files } = await openList();
    files.import = await workbook([
      ['Name', 'Party', 'Phone', 'Notes'],
      ['Asha Devi', 'Buyer', 9840011111, 'x'],
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Import from Excel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import from Excel' }, slow);
    expect(await within(dialog).findByRole('alert', {}, slow)).toHaveTextContent(
      'Choose a column for: Location.',
    );
    expect(within(dialog).getByRole('button', { name: /^Import/ })).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Location' }), { target: { value: '3' } });
    expect(await within(dialog).findByText('1 row is ready to import.', {}, slow)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Import 1 row' })).toBeEnabled();
  });

  it('shows the reason when the file cannot be read', async () => {
    const { files } = await openList();
    const bad = join(dir, 'bad.xlsx');
    (await import('node:fs')).writeFileSync(bad, 'nope');
    files.import = bad;
    fireEvent.click(screen.getByRole('button', { name: 'Import from Excel' }));
    expect(await screen.findByText(/could not be read/, {}, slow)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('exports the list as it is filtered', async () => {
    const { files } = await openList();
    files.export = join(dir, 'out.xlsx');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search requirements' }), {
      target: { value: 'karthik' },
    });
    await waitFor(() => expect(dataRows()).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Export to Excel' }));
    expect(await screen.findByText('Saved 1 requirement to Excel.', {}, slow)).toBeInTheDocument();
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(files.export);
    expect(book.worksheets[0]?.rowCount).toBe(2);
  });
});

/** Sets the follow-up day of a record, a number of days from the clock's today. */
function setFollowUp(rig: Awaited<ReturnType<typeof makeBackendRig>>, id: string, offsetDays: number) {
  const r = rig.requirements.get(id).requirement;
  if (!r) throw new Error('missing');
  const day = new Date(rig.ctx.clock().getTime() + offsetDays * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  rig.requirements.saveChanges({
    id,
    baseVersion: r.version,
    values: {
      party: r.party,
      name: r.name,
      locationText: r.locationText,
      contact: r.contact,
      stage: r.stage,
      handledBy: r.handledBy,
      data: r.data,
      followUpOn: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`,
    },
  });
}

describe('Follow-ups, copy, WhatsApp and remembered filters', () => {
  it('counts my follow-ups, filters to them, and marks an overdue one in red text', async () => {
    await openList(false, (rig) => {
      const karthik = rig.requirements.list({ search: 'YR-0148' })[0];
      const mine = rig.requirements.list({ handledBy: 'u-priya', stage: 'called' })[0];
      setFollowUp(rig, karthik?.id ?? '', -2);
      setFollowUp(rig, mine?.id ?? '', 0);
    });
    const overdue = await screen.findByRole('button', { name: 'Overdue (1)' });
    const today = screen.getByRole('button', { name: 'Due today (1)' });
    expect(
      within(rowFor('Karthik Raman')).getByText(/^Overdue: follow up \d{1,2} \w{3}$/),
    ).toBeInTheDocument();

    fireEvent.click(overdue);
    await waitFor(() => expect(dataRows()).toHaveLength(1));
    expect(overdue).toHaveAttribute('aria-pressed', 'true');
    expect(within(dataRows()[0] as HTMLElement).getByText('Karthik Raman')).toBeInTheDocument();

    fireEvent.click(overdue);
    fireEvent.click(today);
    await waitFor(() => expect(dataRows()).toHaveLength(1));
    expect(within(dataRows()[0] as HTMLElement).queryByText('Karthik Raman')).not.toBeInTheDocument();
  });

  it('copies a number and opens WhatsApp for the record', async () => {
    const { whatsApp } = await openList();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    fireEvent.click(screen.getByRole('button', { name: 'Copy the number of Karthik Raman' }));
    await screen.findByText('Copied 98400 00112.');
    expect(writeText).toHaveBeenCalledWith('98400 00112');

    fireEvent.click(screen.getByRole('button', { name: 'Open WhatsApp for Karthik Raman' }));
    await waitFor(() => expect(whatsApp).toEqual(['https://wa.me/919840000112']));
  });

  it('remembers the party filter for the next visit', async () => {
    await openList();
    fireEvent.click(screen.getByRole('radio', { name: 'Buyers' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Buyers' })).toBeChecked());
    cleanup();
    await openList();
    expect(screen.getByRole('radio', { name: 'Buyers' })).toBeChecked();
    expect(dataRows().length).toBeGreaterThan(0);
  });
});

describe('Import: duplicates and undo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yogyatha-ui-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  async function book(rows: (string | number)[][], name: string) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    rows.forEach((r) => ws.addRow(r));
    const path = join(dir, name);
    await wb.xlsx.writeFile(path);
    return path;
  }

  it('warns about a number that is already in the app and lets the person leave those rows out or not', async () => {
    const { files, rig } = await openList();
    files.import = await book(
      [
        ['Name', 'Party', 'Mobile', 'Area'],
        ['Same As Karthik', 'Buyer', 9840000112, 'Adyar'],
        ['Fresh Person', 'Buyer', 9840088888, 'Adyar'],
      ],
      'dupes.xlsx',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Import from Excel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import from Excel' }, slow);
    expect(
      await within(dialog).findByText(
        '1 row has a mobile number that is already in the app or earlier in your file.',
        {},
        slow,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Row 2: same number as Karthik Raman (YR-0148)')).toBeInTheDocument();
    expect(within(dialog).getByText('1 row is ready to import.')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('switch', { name: 'Leave out these rows' }));
    expect(await within(dialog).findByText('2 rows are ready to import.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Leave out these rows' }));

    const before = rig.requirements.count();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import 1 row' }));
    expect(await within(dialog).findByText('1 requirement was added.', {}, slow)).toBeInTheDocument();
    expect(
      within(dialog).getByText('1 row was left out because the number is already in the app.'),
    ).toBeInTheDocument();
    expect(rig.requirements.count()).toBe(before + 1);
    // Staff cannot undo an import.
    expect(within(dialog).queryByRole('button', { name: 'Undo this import' })).not.toBeInTheDocument();
  });

  it('an admin can undo the import straight away, and from the Deleted list', async () => {
    const { files, rig } = await openList(true);
    files.import = await book(
      [
        ['Name', 'Party', 'Mobile', 'Area'],
        ['Undo One', 'Buyer', 9840055551, 'Adyar'],
        ['Undo Two', 'Seller', 9840055552, 'Adyar'],
      ],
      'undo.xlsx',
    );
    const before = rig.requirements.count();
    fireEvent.click(screen.getByRole('button', { name: 'Import from Excel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import from Excel' }, slow);
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Import 2 rows' }, slow));
    await within(dialog).findByText('2 requirements were added.', {}, slow);
    expect(rig.requirements.count()).toBe(before + 2);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Undo this import' }));
    expect(
      await within(dialog).findByText(
        'Removed 2 requirements. An admin can restore them from Deleted.',
        {},
        slow,
      ),
    ).toBeInTheDocument();
    expect(rig.requirements.count()).toBe(before);
  });

  it('lists recent imports in the Deleted dialog with an Undo button', async () => {
    const { rig } = await openList(true);
    await rig.requirements.importMany(
      [newBuyerValues({ name: 'Listed Import', contact: '9840066661' })],
      'recent.xlsx',
    );
    fireEvent.click(screen.getByRole('button', { name: /^Deleted \(\d+\)$/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Deleted requirements' });
    expect(await within(dialog).findByText(/^recent\.xlsx: 1 requirement added /)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Undo import recent.xlsx' }));
    await waitFor(() => expect(within(dialog).queryByText(/^recent\.xlsx: /)).not.toBeInTheDocument());
    expect(rig.requirements.list({ search: 'Listed Import' })).toHaveLength(0);
  });
});

describe('Waiting on and provisional numbers', () => {
  it('filters the list by who the record is waiting on', async () => {
    const { rig } = await openList();
    const expected = rig.requirements.list({ waitingOn: 'customer' });
    expect(expected.length).toBeGreaterThan(0);
    const all = dataRows().length;
    const chip = screen.getByRole('button', { name: 'Customer' });
    fireEvent.click(chip);
    await waitFor(() => expect(footer()).toContain(`of ${expected.length}.`));
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(dataRows().length).toBeLessThanOrEqual(all);

    fireEvent.click(chip);
    await waitFor(() => expect(footer()).not.toContain(`of ${expected.length}.`));
  });

  it('shows a record that is not shared yet as New, with a hint, not as a number to copy', async () => {
    await openList(false, (rig) => {
      rig.requirements.saveChanges({ values: newBuyerValues({ name: 'Offline Olivia' }) });
    });
    const row = rowFor('Offline Olivia');
    const tag = within(row).getByTitle('Number given when saved to the shared database');
    expect(tag).toHaveTextContent('New');
    expect(within(row).queryByText(/YR-new-/)).not.toBeInTheDocument();
  });
});

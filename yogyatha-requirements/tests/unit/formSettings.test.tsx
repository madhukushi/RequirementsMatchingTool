// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FormSettingsScreen } from '../../src/renderer/screens/admin/FormSettingsScreen';
import { moveField, patchField, removeField, working } from '../../src/renderer/screens/admin/adminEdits';
import { camelKey, uniqueKey } from '../../src/shared/keys';
import { installFakeApi } from './fakeApi';
import { makeBackendRig, newBuyerValues } from './helpers';

afterEach(cleanup);

async function open(startUser = 'u-admin') {
  const rig = await makeBackendRig(startUser);
  const fake = installFakeApi(rig);
  const view = render(<FormSettingsScreen />);
  return { rig, ...fake, view };
}

async function openFields() {
  const ctx = await open();
  await screen.findByRole('table', { name: 'Fields on the Buyer form' });
  return ctx;
}

async function openLists() {
  const ctx = await open();
  fireEvent.click(await screen.findByRole('tab', { name: 'Dropdown lists' }));
  await screen.findByRole('heading', { name: 'Lists' });
  return ctx;
}

const fieldTable = () => screen.getByRole('table', { name: 'Fields on the Buyer form' });
const rowOf = (name: string) => {
  const row = within(fieldTable())
    .getAllByRole('row')
    .find((r) => within(r).queryByText(name, { selector: 'span' }));
  if (!row) throw new Error(`no row for ${name}`);
  return row;
};
const order = () =>
  within(fieldTable())
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[1]?.textContent?.replace('Hidden', '') ?? '');

describe('Form settings: form fields (screens 11 and 12)', () => {
  it('shows the header, the three forms with real counts, and the fields of the Buyer form', async () => {
    const { rig } = await openFields();
    expect(screen.getByRole('heading', { level: 1, name: 'Form settings' })).toBeInTheDocument();
    expect(
      screen.getByText('Choose what each form asks for. The team sees changes after you publish them.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Form fields', selected: true })).toBeInTheDocument();
    // Nothing is waiting, so there is no "not published" note and Publish is off.
    expect(screen.queryByText(/not published/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish changes' })).toBeDisabled();

    const buyerCount = rig.forms.get('buyer').fields.length;
    expect(
      screen.getByRole('button', { name: new RegExp(`Buyer form\\s*${buyerCount} fields`) }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Seller form/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Builder form/ })).toBeInTheDocument();

    expect(order().slice(0, 4)).toEqual(['This is for', 'Name', 'Location', 'GPS URL']);
    const locked = within(fieldTable()).getAllByRole('img', { name: /is needed on every form/ });
    expect(locked.map((l) => l.getAttribute('aria-label'))).toEqual([
      'This is for is needed on every form',
      'Name is needed on every form',
      'Location is needed on every form',
      'Contact is needed on every form',
    ]);
    // The type column names the list, as in the design.
    expect(within(rowOf('Location')).getByText('Auto-match: Areas')).toBeInTheDocument();
    expect(within(rowOf('Property type')).getByText('Dropdown: Property types')).toBeInTheDocument();
    expect(within(rowOf('Photos')).getByText('Photos, up to 10')).toBeInTheDocument();
    expect(within(rowOf('This is for')).getByText('Choice: Buyer, Seller, Builder')).toBeInTheDocument();
    // The first field that can be edited is open in the side panel.
    expect(screen.getByRole('complementary', { name: 'GPS URL' })).toBeInTheDocument();
  });

  it('locked fields cannot be switched off, and the others can', async () => {
    await openFields();
    const row = rowOf('Contact');
    for (const toggle of within(row).getAllByRole('switch')) expect(toggle).toBeDisabled();
    expect(within(rowOf('GPS URL')).getAllByRole('switch')[0]).toBeEnabled();
  });

  it('Required and Shown switches save a draft and count the change', async () => {
    const { rig } = await openFields();
    fireEvent.click(within(rowOf('Details')).getByRole('switch', { name: 'Details is required' }));
    expect(await screen.findByText('1 change not published')).toBeInTheDocument();
    expect(rig.forms.adminAll().forms.buyer.draft?.fields.find((f) => f.key === 'details')?.required).toBe(
      true,
    );

    fireEvent.click(within(rowOf('Details')).getByRole('switch', { name: 'Details is shown' }));
    expect(await within(rowOf('Details')).findByText('Hidden')).toBeInTheDocument();
    // The same field, still one change.
    expect(screen.getByText('1 change not published')).toBeInTheDocument();
    // Staff still see the live form.
    expect(rig.forms.get('buyer').fields.find((f) => f.key === 'details')).toMatchObject({
      required: false,
      shown: true,
    });
  });

  it('moves a field with the arrow keys on its handle and keeps focus there', async () => {
    const { rig } = await openFields();
    const before = order();
    const gps = screen.getByRole('button', { name: /Move GPS URL/ });
    gps.focus();
    fireEvent.keyDown(gps, { key: 'ArrowDown' });
    await waitFor(() => expect(order().indexOf('GPS URL')).toBe(before.indexOf('GPS URL') + 1));
    expect(screen.getByRole('button', { name: /Move GPS URL/ })).toHaveFocus();
    expect(await screen.findByText('1 change not published')).toBeInTheDocument();
    expect(
      rig.forms
        .adminAll()
        .forms.buyer.draft?.fields.map((f) => f.key)
        .indexOf('gpsUrl'),
    ).toBe(before.indexOf('GPS URL') + 1);

    // Back up, and then no further: Location above it is locked, so it is not a place to drop.
    fireEvent.keyDown(screen.getByRole('button', { name: /Move GPS URL/ }), { key: 'ArrowUp' });
    await waitFor(() => expect(order().indexOf('GPS URL')).toBe(before.indexOf('GPS URL')));
    fireEvent.keyDown(screen.getByRole('button', { name: /Move GPS URL/ }), { key: 'ArrowUp' });
    expect(order().indexOf('GPS URL')).toBe(before.indexOf('GPS URL'));
  });

  it('edits a field in the side panel: label and hint', async () => {
    const { rig } = await openFields();
    fireEvent.click(
      within(rowOf('Alternate contact')).getByRole('button', { name: 'Edit Alternate contact' }),
    );
    const panel = screen.getByRole('complementary', { name: 'Alternate contact' });
    expect(within(panel).getByText(/^Buyer form, field \d+ of \d+$/)).toBeInTheDocument();
    expect(within(panel).getByRole('combobox', { name: 'Input type' })).toBeDisabled();
    expect(within(panel).getByRole('combobox', { name: 'Input type' })).toHaveDisplayValue('Mobile number');

    const label = within(panel).getByRole('textbox', { name: 'Label on the form' });
    fireEvent.change(label, { target: { value: 'Second number' } });
    fireEvent.blur(label);
    await waitFor(() =>
      expect(rig.forms.adminAll().forms.buyer.draft?.fields.find((f) => f.key === 'altContact')?.label).toBe(
        'Second number',
      ),
    );
    expect(await screen.findByRole('complementary', { name: 'Second number' })).toBeInTheDocument();

    const hint = screen.getByRole('textbox', { name: 'Hint inside the box' });
    fireEvent.change(hint, { target: { value: 'Home or work' } });
    fireEvent.keyDown(hint, { key: 'Enter' });
    await waitFor(() =>
      expect(rig.forms.adminAll().forms.buyer.draft?.fields.find((f) => f.key === 'altContact')?.hint).toBe(
        'Home or work',
      ),
    );

    // The record's own mobile numbers are always checked.
    expect(screen.getByRole('switch', { name: 'Check for 10 digits' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Check for 10 digits' })).toBeChecked();
  });

  it('an empty label is not saved', async () => {
    const { rig } = await openFields();
    const label = screen.getByRole('textbox', { name: 'Label on the form' });
    fireEvent.change(label, { target: { value: '   ' } });
    fireEvent.blur(label);
    expect(await screen.findByText('Type a label for the field')).toBeInTheDocument();
    expect(rig.forms.adminAll().changes).toBe(0);
  });

  it('the same field on the other forms: wording follows, Required stays with the form', async () => {
    const { rig } = await openFields();
    fireEvent.click(within(rowOf('Property type')).getByRole('button', { name: 'Edit Property type' }));
    const panel = screen.getByRole('complementary', { name: 'Property type' });
    expect(within(panel).getByText('Edits here change this field on all three forms.')).toBeInTheDocument();
    for (const name of ['Buyer', 'Seller', 'Builder'])
      expect(within(panel).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    // This form's chip cannot be switched off from here (use Remove from form).
    expect(within(panel).getByRole('button', { name: 'Buyer' })).toBeDisabled();

    const label = within(panel).getByRole('textbox', { name: 'Label on the form' });
    fireEvent.change(label, { target: { value: 'Kind of property' } });
    fireEvent.blur(label);
    await waitFor(() => expect(rig.forms.adminAll().changes).toBe(3));
    const all = rig.forms.adminAll();
    for (const party of ['buyer', 'seller', 'builder'] as const)
      expect(all.forms[party].draft?.fields.find((f) => f.key === 'propertyType')?.label).toBe(
        'Kind of property',
      );

    fireEvent.click(within(panel).getByRole('switch', { name: 'Required' }));
    await waitFor(() =>
      expect(
        rig.forms.adminAll().forms.buyer.draft?.fields.find((f) => f.key === 'propertyType')?.required,
      ).toBe(false),
    );
    expect(
      rig.forms.adminAll().forms.seller.draft?.fields.find((f) => f.key === 'propertyType')?.required,
    ).toBe(true);
  });

  it('adds a field to another form from the chips, and takes it off again', async () => {
    const { rig } = await openFields();
    fireEvent.click(within(rowOf('Details')).getByRole('button', { name: 'Edit Details' }));
    const panel = screen.getByRole('complementary', { name: 'Details' });
    // The Builder form has no Details field.
    expect(within(panel).getByRole('button', { name: 'Builder' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(within(panel).getByRole('button', { name: 'Builder' }));
    await waitFor(() =>
      expect(rig.forms.adminAll().forms.builder.draft?.fields.map((f) => f.key)).toContain('details'),
    );
    fireEvent.click(await within(panel).findByRole('button', { name: 'Builder', pressed: true }));
    await waitFor(() => expect(rig.forms.adminAll().forms.builder.draft).toBeNull());
  });

  it('Remove from form takes the field off the draft; locked fields cannot be removed', async () => {
    const { rig } = await openFields();
    fireEvent.click(within(rowOf('Details')).getByRole('button', { name: 'Edit Details' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove from form' }));
    await waitFor(() =>
      expect(rig.forms.adminAll().forms.buyer.draft?.fields.map((f) => f.key)).not.toContain('details'),
    );
    expect(screen.queryByRole('complementary', { name: 'Details' })).not.toBeInTheDocument();

    fireEvent.click(within(rowOf('Contact')).getByRole('button', { name: 'Edit Contact' }));
    expect(screen.getByRole('button', { name: 'Remove from form' })).toBeDisabled();
  });

  it('closing the panel hides it, and each form remembers its own selection', async () => {
    await openFields();
    fireEvent.click(screen.getByRole('button', { name: 'Close the field settings' }));
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Seller form/ }));
    expect(await screen.findByRole('table', { name: 'Fields on the Seller form' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'GPS URL' })).toBeInTheDocument();
  });

  it('adds Loan status as a Dropdown from the dialog with all 12 kinds of answer, then publishes it', async () => {
    const { rig } = await openFields();
    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a field to the Buyer form' });
    expect(within(dialog).getByText('First choose what kind of answer the field takes.')).toBeInTheDocument();
    const kinds = within(dialog).getAllByRole('radio');
    expect(kinds.map((k) => k.querySelector('span')?.textContent)).toEqual([
      'Short text',
      'Long text',
      'Number',
      'Price range',
      'Mobile number',
      'Dropdown',
      'Auto-match list',
      'Map link',
      'Date',
      'Yes or no',
      'Photos',
      'File',
    ]);
    expect(within(dialog).getByRole('radio', { name: /Short text/ })).toBeChecked();
    // The Add field button waits for a label.
    expect(within(dialog).getByRole('button', { name: 'Add field' })).toBeDisabled();

    fireEvent.click(within(dialog).getByRole('radio', { name: /^Dropdown/ }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Label on the form' }), {
      target: { value: 'Loan status' },
    });
    expect(within(dialog).getByRole('combobox', { name: 'Options come from' })).toHaveDisplayValue(
      'New list: Loan status',
    );
    expect(within(dialog).getByRole('button', { name: 'Buyer', pressed: true })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Seller', pressed: false })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add field' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('1 change not published')).toBeInTheDocument();
    expect(within(rowOf('Loan status')).getByText('Dropdown: Loan status')).toBeInTheDocument();
    expect(rig.listsAdmin.overview().some((l) => l.list.key === 'loanStatus')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Publish changes' }));
    expect(await screen.findByText('Published. The team sees the new form now.')).toBeInTheDocument();
    expect(screen.queryByText(/not published/)).not.toBeInTheDocument();
    expect(rig.forms.get('buyer').fields.at(-1)).toMatchObject({ key: 'loanStatus', input: 'dropdown' });
    // Seller and Builder are untouched.
    expect(rig.forms.get('seller').fields.some((f) => f.key === 'loanStatus')).toBe(false);
  });

  it('the dialog shows a refusal in place, and a form that has photos cannot get a second field of photos', async () => {
    await openFields();
    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Label on the form' }), {
      target: { value: 'Details' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add field' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'already has a field called "Details"',
    );

    fireEvent.click(within(dialog).getByRole('radio', { name: /^Photos/ }));
    expect(within(dialog).getByRole('button', { name: /Buyer \(Already on this form\)/ })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Add field' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('Preview form shows the draft the way staff will see it', async () => {
    const { rig } = await openFields();
    rig.forms.addField({ parties: ['buyer'], label: 'Loan status', input: 'shortText' });
    cleanup();
    render(<FormSettingsScreen />);
    await screen.findByRole('table', { name: 'Fields on the Buyer form' });
    fireEvent.click(screen.getByRole('button', { name: 'Preview form' }));
    const dialog = await screen.findByRole('dialog', { name: 'Preview of the Buyer form' });
    expect(within(dialog).getByText(/Showing your unpublished changes/)).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Loan status' })).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Loan status' }), {
      target: { value: 'Approved' },
    });
    expect(within(dialog).getByRole('textbox', { name: 'Loan status' })).toHaveValue('Approved');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close preview' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(rig.requirements.list({ search: 'Approved' })).toHaveLength(0);
  });

  it('says so when the person is not an admin', async () => {
    await open('u-priya');
    expect(await screen.findByRole('alert')).toHaveTextContent('The form settings could not be loaded.');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows a refusal from the main process as a message', async () => {
    await openFields();
    const spy = vi.spyOn(window.api.forms, 'saveDrafts').mockResolvedValueOnce({
      ok: false,
      code: 'VALIDATION',
      message: 'The list changed.',
    });
    fireEvent.click(within(rowOf('Details')).getByRole('switch', { name: 'Details is required' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The list changed.');
    spy.mockRestore();
  });
});

describe('Form settings: dropdown lists (screen 13)', () => {
  const optionsTable = (name: string) => screen.getByRole('table', { name: `Options in ${name}` });
  const optionRows = (name: string) => within(optionsTable(name)).getAllByRole('row').slice(1);

  it('lists the lists with real counts and says where each is used', async () => {
    await openLists();
    const types = screen.getByRole('button', { name: /^Property types/ });
    expect(types).toHaveTextContent('4 options, used in 3 forms');
    expect(screen.getByRole('button', { name: /^Stages/ })).toHaveTextContent('5 options, used in 3 forms');
    expect(screen.getByRole('button', { name: /^Areas/ })).toHaveTextContent('14 places, learns new ones');
    expect(screen.getByRole('button', { name: /^Documents/ })).toHaveTextContent('4 options, Seller form');
    expect(screen.getByRole('button', { name: /^Call with/ })).toHaveTextContent('3 options, Call notes');
    expect(types).toHaveAttribute('aria-pressed', 'true');
    expect(
      await screen.findByText('Used by Property type on the Buyer, Seller and Builder forms'),
    ).toBeInTheDocument();
  });

  it('shows the options of a list in order with how many records use each', async () => {
    const { rig } = await openLists();
    await screen.findByRole('table', { name: 'Options in Property types' });
    const rows = optionRows('Property types');
    expect(rows.map((r) => within(r).getAllByRole('cell')[1]?.textContent)).toEqual([
      'Apartment',
      'Villa',
      'Land',
      'Independent house',
    ]);
    const apartments = rig.requirements.list({}).filter((r) => r.data['propertyType'] === 'apartment').length;
    expect(within(rows[0]!).getByText(`${apartments} records`)).toBeInTheDocument();
    // A list that is only a dropdown cannot take typed text.
    const toggle = screen.getByRole('switch', { name: 'Let staff add new options while typing' });
    expect(toggle).toBeDisabled();
    expect(
      screen.getByText('Only lists used by an Auto-match field can learn new options.'),
    ).toBeInTheDocument();
  });

  it('adds an option with Enter, and refuses one that is already there', async () => {
    const { rig } = await openLists();
    await screen.findByRole('table', { name: 'Options in Property types' });
    const box = screen.getByRole('textbox', { name: 'Add an option' });
    fireEvent.change(box, { target: { value: 'Farm house' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await within(optionsTable('Property types')).findByText('Farm house')).toBeInTheDocument();
    expect(box).toHaveValue('');
    expect(rig.listsAdmin.options('propertyTypes').map((o) => o.option.label)).toContain('Farm house');

    fireEvent.change(box, { target: { value: 'villa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('"Villa" is already on this list.')).toBeInTheDocument();
  });

  it('renames an option', async () => {
    const { rig } = await openLists();
    await screen.findByRole('table', { name: 'Options in Property types' });
    fireEvent.click(screen.getByRole('button', { name: 'Rename Land' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename option' });
    const box = within(dialog).getByRole('textbox', { name: 'Option name' });
    expect(box).toHaveValue('Land');
    fireEvent.change(box, { target: { value: 'Plot' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(optionsTable('Property types')).findByText('Plot')).toBeInTheDocument();
    expect(rig.listsAdmin.options('propertyTypes').find((o) => o.option.value === 'land')?.option.label).toBe(
      'Plot',
    );
  });

  it('asks for a replacement before it deletes an option that records use', async () => {
    const { rig } = await openLists();
    await screen.findByRole('table', { name: 'Options in Property types' });
    const villas = rig.listsAdmin.options('propertyTypes').find((o) => o.option.value === 'villa')!.records;
    fireEvent.click(screen.getByRole('button', { name: 'Delete Villa' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete \u201cVilla\u201d?' });
    expect(
      within(dialog).getByText(new RegExp(`${villas} records use \u201cVilla\u201d`)),
    ).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Delete option' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Use instead' }), {
      target: {
        value: rig.listsAdmin.options('propertyTypes').find((o) => o.option.value === 'house')!.option.id,
      },
    });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(within(optionsTable('Property types')).queryByText('Villa')).not.toBeInTheDocument();
    expect(rig.requirements.list({}).some((r) => r.data['propertyType'] === 'villa')).toBe(false);
  });

  it('deletes an option nobody uses without asking for a replacement', async () => {
    const { rig } = await open();
    rig.listsAdmin.addOption({ listKey: 'propertyTypes', label: 'Warehouse' });
    cleanup();
    render(<FormSettingsScreen />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Dropdown lists' }));
    await within(await screen.findByRole('table', { name: 'Options in Property types' })).findByText(
      'Warehouse',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete Warehouse' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('No record uses this option.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete option' }));
    await waitFor(() =>
      expect(within(optionsTable('Property types')).queryByText('Warehouse')).not.toBeInTheDocument(),
    );
  });

  it('reorders an option with the arrow keys on its handle', async () => {
    const { rig } = await openLists();
    await screen.findByRole('table', { name: 'Options in Property types' });
    const villa = screen.getByRole('button', { name: /Move Villa/ });
    villa.focus();
    fireEvent.keyDown(villa, { key: 'ArrowDown' });
    await waitFor(() =>
      expect(rig.listsAdmin.options('propertyTypes').map((o) => o.option.value)).toEqual([
        'apartment',
        'land',
        'villa',
        'house',
      ]),
    );
    expect(screen.getByRole('button', { name: /Move Villa/ })).toHaveFocus();
  });

  it('the first and last stage show a lock and cannot be edited or deleted', async () => {
    await openLists();
    fireEvent.click(screen.getByRole('button', { name: /^Stages/ }));
    await screen.findByRole('table', { name: 'Options in Stages' });
    expect(screen.getByRole('img', { name: 'New is a fixed stage' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Closed is a fixed stage' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rename New' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete Closed' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Rename Called' })).toBeEnabled();
    expect(screen.getByText('Used by Stage on every form')).toBeInTheDocument();
  });

  it('creates a list and renames a list', async () => {
    const { rig } = await openLists();
    fireEvent.click(screen.getByRole('button', { name: 'New list' }));
    const dialog = await screen.findByRole('dialog', { name: 'New list' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'List name' }), {
      target: { value: 'Facing' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create list' }));
    expect(await screen.findByRole('table', { name: 'Options in Facing' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Facing/ })).toHaveTextContent('0 options, new');
    expect(screen.getByText('No form uses this list yet.')).toBeInTheDocument();
    expect(rig.listsAdmin.overview().some((l) => l.list.key === 'facing')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Rename list' }));
    const rename = await screen.findByRole('dialog', { name: 'Rename list' });
    fireEvent.change(within(rename).getByRole('textbox', { name: 'List name' }), {
      target: { value: 'Plot facing' },
    });
    fireEvent.click(within(rename).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('table', { name: 'Options in Plot facing' })).toBeInTheDocument();

    // A name that is taken stays in the dialog with the reason.
    fireEvent.click(screen.getByRole('button', { name: 'New list' }));
    const again = await screen.findByRole('dialog', { name: 'New list' });
    fireEvent.change(within(again).getByRole('textbox', { name: 'List name' }), {
      target: { value: 'sizes' },
    });
    fireEvent.click(within(again).getByRole('button', { name: 'Create list' }));
    expect(await within(again).findByText('There is already a list called "sizes".')).toBeInTheDocument();
  });

  it('turns "Let staff add new options while typing" on and off for the Areas list', async () => {
    const { rig } = await openLists();
    fireEvent.click(screen.getByRole('button', { name: /^Areas/ }));
    await screen.findByRole('table', { name: 'Options in Areas' });
    const toggle = screen.getByRole('switch', { name: 'Let staff add new options while typing' });
    expect(toggle).toBeChecked();
    expect(screen.getByText('On: new options wait for your review')).toBeInTheDocument();
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByRole('switch', { name: /Let staff add/ })).not.toBeChecked());
    expect(screen.getByText('Off: staff can only pick from this list')).toBeInTheDocument();
    expect(rig.listsAdmin.overview().find((l) => l.list.key === 'areas')?.list.allowNew).toBe(false);
  });

  it('reviews the areas staff typed: Add to list and Merge into an area', async () => {
    const { rig } = await open();
    rig.session.switchDemoUser('u-priya');
    rig.requirements.saveChanges({ values: newBuyerValues({ name: 'A', locationText: 'Karapakkam' }) });
    rig.requirements.saveChanges({
      values: newBuyerValues({ name: 'C', locationText: 'Velachary', contact: '9840022222' }),
    });
    rig.session.switchDemoUser('u-admin');
    cleanup();
    render(<FormSettingsScreen />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Dropdown lists' }));
    expect(await screen.findByText('2 new places to review')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Staff typed places that are not on the Areas list yet. Merge spelling mistakes or add them.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Review: Areas' }));
    const dialog = await screen.findByRole('dialog', { name: 'Review new options for Areas' });
    expect(await within(dialog).findByText('Karapakkam')).toBeInTheDocument();
    expect(within(dialog).getAllByText('1 record typed this')).toHaveLength(2);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Karapakkam to the list' }));
    await waitFor(() =>
      expect(within(dialog).queryByText('Karapakkam', { selector: 'p' })).not.toBeInTheDocument(),
    );

    const merge = within(dialog).getByRole('button', { name: 'Merge Velachary' });
    expect(merge).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Merge Velachary into an option' }), {
      target: {
        value: rig.listsAdmin.options('areas').find((o) => o.option.value === 'velachery')!.option.id,
      },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Merge Velachary' }));
    expect(await within(dialog).findByText('Nothing is waiting for review.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByText(/new places to review/)).not.toBeInTheDocument());
    expect(rig.listsAdmin.options('areas').some((o) => o.option.label === 'Karapakkam')).toBe(true);
  });
});

describe('Form settings: editing helpers', () => {
  it('builds field keys from labels that are safe in a column or a JSON path', () => {
    expect(camelKey('Loan status')).toBe('loanStatus');
    expect(camelKey('  Site-visit (date)! ')).toBe('siteVisitDate');
    expect(camelKey('2 BHK price')).toBe('n2BhkPrice');
    expect(camelKey('வேளச்சேரி')).toBe('');
    expect(uniqueKey('வேளச்சேரி', new Set(), 'field')).toBe('field');
    expect(uniqueKey('Loan status', new Set(['loanStatus', 'loanStatus2']), 'field')).toBe('loanStatus3');
  });

  it('patchField shares wording with a form that words the field the same, and not with one that does not', async () => {
    const rig = await makeBackendRig('u-admin');
    const forms = rig.forms.adminAll();
    // "Name" is "Builder" on the Builder form on purpose, so a new label on the Buyer form must not reach it.
    const out = patchField(forms, 'buyer', 'name', { label: 'Customer name' });
    expect(out.map((d) => d.party).sort()).toEqual(['buyer', 'seller']);
    // Required belongs to each form.
    const required = patchField(forms, 'buyer', 'propertyType', { required: false });
    expect(required.map((d) => d.party)).toEqual(['buyer']);
  });

  it('moveField and removeField do not change the original', async () => {
    const rig = await makeBackendRig('u-admin');
    const def = working(rig.forms.adminAll(), 'buyer');
    const keys = def.fields.map((f) => f.key);
    const moved = moveField(def, 'gpsUrl', 'altContact');
    expect(def.fields.map((f) => f.key)).toEqual(keys);
    expect(moved.fields.map((f) => f.key).indexOf('gpsUrl')).toBe(keys.indexOf('altContact'));
    expect(removeField(def, 'details').fields.map((f) => f.key)).not.toContain('details');
    expect(moveField(def, 'gpsUrl', 'gpsUrl')).toBe(def);
  });
});

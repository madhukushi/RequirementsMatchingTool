// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RequirementScreen } from '../../src/renderer/screens/requirement/RequirementScreen';
import { recordPath } from '../../src/renderer/routes';
import { demoStaff } from '../../src/renderer/state/session';
import { installFakeApi } from './fakeApi';
import { makeBackendRig } from './helpers';

afterEach(cleanup);

async function open(id?: string) {
  const rig = await makeBackendRig('u-priya');
  const { api, openedMaps } = installFakeApi(rig);
  const navigate = vi.fn();
  const requirement = id ? rig.requirements.list({ search: id })[0] : undefined;
  const view = render(<RequirementScreen id={requirement?.id} me={demoStaff} navigate={navigate} />);
  await screen.findByRole('radiogroup', { name: 'This is for' });
  return { rig, api, openedMaps, navigate, requirement, view };
}

const type = (name: string | RegExp, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
const blur = (name: string | RegExp) => fireEvent.blur(screen.getByRole('textbox', { name }));

describe('Requirement screen: open record (1A)', () => {
  it('shows the Buyer form with the saved values, the header and the call notes', async () => {
    await open('YR-0148');
    expect(screen.getByRole('heading', { level: 1, name: 'Karthik Raman' })).toBeInTheDocument();
    expect(screen.getByText(/Requirement YR-0148, added 18 Dec by Priya S/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Buyer' })).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Karthik Raman');
    expect(screen.getByRole('combobox', { name: 'Location' })).toHaveValue('Velachery, Chennai');
    expect(screen.getByRole('textbox', { name: 'Contact' })).toHaveValue('98400 00112');
    expect(screen.getByRole('textbox', { name: 'Budget' })).toHaveValue('₹95 lakh to ₹1.1 crore');
    expect(screen.getByRole('combobox', { name: 'Stage' })).toHaveValue('siteVisit');
    expect(screen.getByRole('combobox', { name: 'Waiting on' })).toHaveValue('customer');
    // The three notes from the design, newest first.
    const notes = screen.getByRole('region', { name: 'Call notes' });
    expect(within(notes).getAllByRole('listitem')).toHaveLength(3);
    expect(await within(notes).findByText(/Marudham has two 3 BHK flats left/)).toBeInTheDocument();
  });

  it('shows the green helper lines for a saved area and a registered builder', async () => {
    await open('YR-0148');
    expect(
      await screen.findByText('Matched to a saved area. New places are kept as you type them.'),
    ).toBeInTheDocument();
    expect(await screen.findByText('Registered builder with 4 projects on file')).toBeInTheDocument();
  });

  it('shows "not found" when the record is gone', async () => {
    const rig = await makeBackendRig('u-priya');
    installFakeApi(rig);
    render(<RequirementScreen id="01JNOPE" me={demoStaff} navigate={vi.fn()} />);
    expect(await screen.findByText('This requirement no longer exists')).toBeInTheDocument();
  });

  it('shows an error with Try again when loading fails', async () => {
    const rig = await makeBackendRig('u-priya');
    const { api } = installFakeApi(rig);
    api.forms.get = () =>
      Promise.resolve({ ok: false, code: 'INTERNAL', message: 'Something went wrong. Try again.' }) as never;
    render(<RequirementScreen id={rig.requirements.list()[0]!.id} me={demoStaff} navigate={vi.fn()} />);
    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('Requirement screen: the three forms (1A, 1B, 1C)', () => {
  it('the party switch changes the form and keeps the name and location', async () => {
    await open('YR-0148');
    expect(screen.queryByRole('group', { name: 'Documents' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Seller' }));
    expect(await screen.findByRole('group', { name: 'Documents' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Karthik Raman');
    expect(screen.getByRole('combobox', { name: 'Location' })).toHaveValue('Velachery, Chennai');
    expect(screen.getByRole('textbox', { name: 'Land area' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Builder' }));
    expect(await screen.findByRole('textbox', { name: 'Project' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Builder' })).toHaveValue('Karthik Raman'); // the Builder row is the name
    expect(screen.getByText('Brochure')).toBeInTheDocument();
  });

  it('the Seller form shows the design values: property row, area row, document chips', async () => {
    await open('YR-0152');
    expect(screen.getByRole('radio', { name: 'Seller' })).toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Property type' })).toHaveValue('villa');
    expect(screen.getByRole('textbox', { name: 'Asking price' })).toHaveValue('₹2.4 crore');
    expect(screen.getByText('Asking')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Land area' })).toHaveValue('2,400');
    expect(screen.getByText('sq ft land')).toBeInTheDocument();
    const docs = screen.getByRole('group', { name: 'Documents' });
    expect(within(docs).getByRole('button', { name: 'Title deed' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(docs).getByRole('button', { name: 'Approved plan' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('the Builder form shows the brochure and the Open to chips', async () => {
    await open('YR-0151');
    expect(screen.getByRole('combobox', { name: 'Builder' })).toHaveValue('Marudham Homes');
    expect(screen.getByRole('textbox', { name: 'Price range' })).toHaveValue('₹98 lakh to ₹1.05 crore');
    expect(screen.getByText('Lake View brochure.pdf')).toBeInTheDocument();
    expect(screen.getByText('PDF')).toBeInTheDocument();
    const openTo = screen.getByRole('group', { name: 'Open to' });
    expect(within(openTo).getByRole('button', { name: 'Bulk booking' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

describe('Requirement screen: new requirement (7)', () => {
  it('opens empty with the placeholders, Location focused, and no Delete button', async () => {
    await open();
    expect(screen.getByRole('heading', { level: 1, name: 'New requirement' })).toBeInTheDocument();
    expect(screen.getByText('Not saved yet')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Location' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Details' })).toHaveAttribute(
      'placeholder',
      'What are they looking for?',
    );
    expect(screen.getByRole('textbox', { name: 'Alternate contact' })).toHaveAttribute(
      'placeholder',
      'Optional',
    );
    expect(screen.getByRole('textbox', { name: 'Budget' })).toHaveAttribute('placeholder', 'Budget');
    expect(screen.getByText('Drop photos here')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View photos' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByText(/No calls yet/)).toBeInTheDocument();
  });

  it('typing "Vel" shows the three areas with their counts and the keep option', async () => {
    await open();
    const location = screen.getByRole('combobox', { name: 'Location' });
    fireEvent.change(location, { target: { value: 'Vel' } });
    const list = await screen.findByRole('listbox');
    const options = within(list).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringMatching(/^Velachery, Chennai\d+ records here$/),
      expect.stringMatching(/^Velappanchavadi, Chennai1 record here$/),
      expect.stringMatching(/^Vellore1 record here$/),
      'Keep “Vel” as typedSaves it as a new place',
    ]);
  });

  it('picking a suggestion fills the field; keeping as typed leaves the text and shows no match', async () => {
    await open();
    const location = screen.getByRole('combobox', { name: 'Location' });
    fireEvent.change(location, { target: { value: 'Vel' } });
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Velappanchavadi/ }));
    expect(location).toHaveValue('Velappanchavadi, Chennai');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(await screen.findByText(/Matched to a saved area/)).toBeInTheDocument();

    fireEvent.change(location, { target: { value: 'Vel' } });
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Keep “Vel” as typed/ }));
    expect(location).toHaveValue('Vel');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('works from the keyboard: arrows move, Enter picks, Escape closes', async () => {
    await open();
    const location = screen.getByRole('combobox', { name: 'Location' });
    fireEvent.change(location, { target: { value: 'Vel' } });
    await screen.findByRole('listbox');
    fireEvent.keyDown(location, { key: 'ArrowDown' });
    fireEvent.keyDown(location, { key: 'Enter' });
    expect(location).toHaveValue('Velappanchavadi, Chennai');
    fireEvent.change(location, { target: { value: 'Vel' } });
    await screen.findByRole('listbox');
    fireEvent.keyDown(location, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('typing Tamil finds the area through its alias', async () => {
    await open();
    fireEvent.change(screen.getByRole('combobox', { name: 'Location' }), { target: { value: 'வேளச்' } });
    expect(await screen.findByRole('option', { name: /Velachery, Chennai/ })).toBeInTheDocument();
  });

  it('builder: found shows project counts and "Not registered yet"; a new name shows the amber note', async () => {
    await open();
    const builder = screen.getByRole('combobox', { name: 'Builder' });
    fireEvent.change(builder, { target: { value: 'Mar' } });
    const list = await screen.findByRole('listbox');
    expect(within(list).getByRole('option', { name: /Marudham Homes4 projects/ })).toBeInTheDocument();
    expect(within(list).getByRole('option', { name: /Marina Bay Builders1 project$/ })).toBeInTheDocument();
    expect(
      within(list).getByRole('option', { name: /Keep “Mar” as typedNot registered yet/ }),
    ).toBeInTheDocument();

    fireEvent.change(builder, { target: { value: 'Pon Vayal Builders' } });
    fireEvent.blur(builder);
    expect(
      await screen.findByText(
        'New name, kept as typed. Register this builder to link projects and phone numbers.',
      ),
    ).toBeInTheDocument();
  });

  it('a wrong mobile number shows the design message and a red field', async () => {
    await open();
    type('Contact', '90030 001');
    blur('Contact');
    expect(
      await screen.findByText('This number has only 8 digits. A mobile number needs 10.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Contact' })).toHaveAttribute('aria-invalid', 'true');
    type('Contact', '90030 00178');
    blur('Contact');
    expect(screen.queryByText(/has only/)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Contact' })).toHaveValue('90030 00178');
  });

  it('Open map is available only for a valid link and asks the main process to open it', async () => {
    const { openedMaps } = await open();
    const button = screen.getByRole('button', { name: 'Open map' });
    expect(button).toBeDisabled();
    type('GPS URL', '12.9815, 80.2180');
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await waitFor(() => expect(openedMaps).toEqual(['12.9815, 80.2180']));
    type('GPS URL', 'nonsense');
    expect(button).toBeDisabled();
  });
});

describe('Requirement screen: header', () => {
  it('changing the stage sets Waiting on, and a different choice afterwards is kept', async () => {
    await open('YR-0148');
    const stage = screen.getByRole('combobox', { name: 'Stage' });
    const waiting = screen.getByRole('combobox', { name: 'Waiting on' });
    fireEvent.change(stage, { target: { value: 'negotiation' } });
    expect(waiting).toHaveValue('md');
    fireEvent.change(stage, { target: { value: 'closed' } });
    expect(waiting).toHaveValue('none');
    fireEvent.change(waiting, { target: { value: 'customer' } });
    expect(waiting).toHaveValue('customer');
  });
});

describe('Requirement screen: Save and Save changes', () => {
  it('Save keeps a draft on this PC and does not queue anything for the team', async () => {
    const { rig, requirement } = await open('YR-0148');
    type('Details', 'Changed on this PC only');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Saved on this PC at/)).toBeInTheDocument();
    expect(screen.getByText('Draft on this PC')).toBeInTheDocument();

    const opened = rig.requirements.get(requirement!.id);
    expect(opened.draft?.values.data?.['details']).toBe('Changed on this PC only');
    expect(opened.requirement?.data['details']).not.toBe('Changed on this PC only');
    expect(rig.cache.hasPending('requirements', requirement!.id)).toBe(false);
  });

  it('a saved draft comes back when the screen opens again', async () => {
    const { rig, requirement, view } = await open('YR-0148');
    type('Details', 'Come back to this');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(/Saved on this PC at/);
    view.unmount();
    render(<RequirementScreen id={requirement!.id} me={demoStaff} navigate={vi.fn()} />);
    expect(await screen.findByDisplayValue('Come back to this')).toBeInTheDocument();
    expect(screen.getByText('Draft on this PC')).toBeInTheDocument();
    expect(rig.requirements.drafts()).toHaveLength(1);
  });

  it('a new requirement saved as a draft moves to its own address', async () => {
    const { rig, navigate } = await open();
    type('Name', 'Rajesh Kumar');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    const [path, options] = navigate.mock.calls[0] as [string, { replace: boolean }];
    expect(path).toMatch(/^\/requirement\/[0-9A-Z]{26}$/);
    expect(options).toEqual({ replace: true });
    expect(rig.requirements.drafts().map((d) => d.name)).toEqual(['Rajesh Kumar']);
    expect(rig.requirements.list({ search: 'Rajesh' })).toHaveLength(0); // not a record yet
  });

  it('Save changes on an empty form lists what is missing and focuses the first problem', async () => {
    const { rig } = await open();
    const before = rig.requirements.list().length;
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Check the fields marked in red.')).toBeInTheDocument();
    expect(screen.getByText('Name is required')).toBeInTheDocument();
    expect(screen.getByText('Location is required')).toBeInTheDocument();
    expect(screen.getByText('Contact is required')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
    expect(rig.requirements.list()).toHaveLength(before);
  });

  it('Save changes creates the record, adds it to the outbox and the pending call note', async () => {
    const { rig, navigate } = await open();
    rig.adapter.setOffline(true); // keeps the change in the outbox so the test can see it
    type('Name', 'Rajesh Kumar');
    fireEvent.change(screen.getByRole('combobox', { name: 'Location' }), { target: { value: 'Velachery' } });
    type('Contact', '98400 00999');
    fireEvent.change(screen.getByRole('combobox', { name: 'Property type' }), {
      target: { value: 'apartment' },
    });
    type('Budget', '90L to 1.1cr');
    fireEvent.change(screen.getByPlaceholderText('Type what was said on the call'), {
      target: { value: 'First call' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(await screen.findByText('First call')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());

    const created = rig.requirements.list({ search: 'Rajesh' })[0]!;
    expect(created).toMatchObject({
      name: 'Rajesh Kumar',
      contact: '9840000999',
      stage: 'new',
      waitingOn: 'team',
      handledBy: 'u-priya',
      createdBy: 'u-priya',
    });
    expect(created.data).toMatchObject({
      propertyType: 'apartment',
      budget: { min: 9_000_000, max: 11_000_000 },
    });
    expect(created.locationId).toBeDefined(); // linked to the saved area
    expect(rig.cache.hasPending('requirements', created.id)).toBe(true);
    expect(rig.callNotes.list(created.id).map((n) => n.body)).toEqual(['First call']);
    expect(navigate).toHaveBeenCalledWith(`/requirement/${created.id}`, { replace: true });
  });

  it('Save changes on a record queues the edit and keeps the person on the same screen', async () => {
    const { rig, requirement } = await open('YR-0148');
    rig.adapter.setOffline(true);
    type('Details', 'East facing, now wants a lift too');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/Saved\. It is shared with the team/)).toBeInTheDocument();
    const saved = rig.requirements.get(requirement!.id);
    expect(saved.requirement?.data['details']).toBe('East facing, now wants a lift too');
    expect(rig.cache.hasPending('requirements', requirement!.id)).toBe(true);
    expect(saved.draft).toBeNull();
    expect(screen.queryByText('Draft on this PC')).not.toBeInTheDocument();
  });

  it('saves the follow-up date from the header and clears it when emptied', async () => {
    const { rig, requirement } = await open('YR-0148');
    rig.adapter.setOffline(true);
    const date = screen.getByLabelText('Follow up on');
    expect(date).toHaveValue('');
    fireEvent.change(date, { target: { value: '2026-12-30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText(/Saved\. It is shared with the team/);
    expect(rig.requirements.get(requirement!.id).requirement?.followUpOn).toBe('2026-12-30');

    fireEvent.change(screen.getByLabelText('Follow up on'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(rig.requirements.get(requirement!.id).requirement?.followUpOn).toBeUndefined(),
    );
  });

  it('says when the number is already on another record, links to it, and still allows saving', async () => {
    const { rig, navigate } = await open();
    rig.adapter.setOffline(true);
    type('Name', 'Someone Else');
    fireEvent.change(screen.getByRole('textbox', { name: 'Contact' }), { target: { value: '98400 00112' } });
    const notice = await screen.findByText(/Karthik Raman already has YR-0148 with this number/);
    expect(notice).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open YR-0148' }));
    expect(navigate).toHaveBeenCalledWith(recordPath(rig.requirements.duplicates('9840000112')[0]!.id));
    expect(rig.requirements.duplicates('9840000112')).toHaveLength(1); // nothing was blocked or changed
  });

  it('an untouched price is not rewritten by Save changes', async () => {
    const { rig, requirement } = await open('YR-0148');
    const before = requirement!.data['budget'];
    type('Details', 'Small edit');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText(/Saved\. It is shared/);
    expect(rig.requirements.get(requirement!.id).requirement?.data['budget']).toEqual(before);
  });

  it('warns when someone else saved first, and Save anyway replaces their change', async () => {
    const { rig, requirement } = await open('YR-0148');
    await rig.adapter.writeAsOtherComputer('requirements', {
      ...requirement!,
      updatedBy: 'u-arun',
      data: { ...requirement!.data, details: 'Arun changed this' },
    });
    await rig.engine.syncNow();

    type('Details', 'Priya changed this');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(document.querySelector('dialog[open]')).not.toBeNull());
    expect(screen.getByRole('dialog', { name: 'This requirement was changed' })).toBeInTheDocument();
    expect(rig.requirements.get(requirement!.id).requirement?.data['details']).toBe('Arun changed this');

    fireEvent.click(screen.getByRole('button', { name: 'Save anyway' }));
    await screen.findByText(/Saved\. It is shared/);
    expect(rig.requirements.get(requirement!.id).requirement?.data['details']).toBe('Priya changed this');
  });

  it('shows the error when the save is refused', async () => {
    const { api } = await open('YR-0148');
    api.requirements.saveChanges = () =>
      Promise.resolve({ ok: false, code: 'VALIDATION', message: 'Name is required' }) as never;
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert', { name: '' })).toHaveTextContent('Name is required');
  });
});

describe('Requirement screen: call notes', () => {
  it('adds, edits and deletes a note on a saved record', async () => {
    const { rig, requirement } = await open('YR-0148');
    rig.adapter.setOffline(true);
    const panel = screen.getByRole('region', { name: 'Call notes' });
    fireEvent.change(within(panel).getByPlaceholderText('Type what was said on the call'), {
      target: { value: 'Site visit booked for Sunday' },
    });
    fireEvent.change(within(panel).getByRole('combobox', { name: 'Call with' }), {
      target: { value: 'builder' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Add note' }));
    expect(await within(panel).findByText('Site visit booked for Sunday')).toBeInTheDocument();
    const added = rig.callNotes.list(requirement!.id).find((n) => n.body === 'Site visit booked for Sunday')!;
    expect(added.callWith).toBe('builder');
    expect(rig.cache.hasPending('callNotes', added.id)).toBe(true);

    fireEvent.click(within(panel).getAllByRole('button', { name: 'Edit note' })[0]!);
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Edit note' }), {
      target: { value: 'Site visit moved to Monday' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(within(panel).queryByRole('textbox', { name: 'Edit note' })).not.toBeInTheDocument(),
    );
    expect(within(panel).getByText('Site visit moved to Monday')).toBeInTheDocument();

    fireEvent.click(within(panel).getAllByRole('button', { name: 'Delete note' })[0]!);
    const confirm = await screen.findByRole('dialog', { name: 'Delete this note?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete note' }));
    await waitFor(() =>
      expect(within(panel).queryByText('Site visit moved to Monday')).not.toBeInTheDocument(),
    );
    expect(rig.callNotes.list(requirement!.id).some((n) => n.id === added.id)).toBe(false);
  });

  it('defaults "Call with" to the party of the record', async () => {
    await open('YR-0152');
    expect(screen.getByRole('combobox', { name: 'Call with' })).toHaveValue('seller');
  });
});

describe('Requirement screen: Delete', () => {
  it('is only there for a saved record', async () => {
    await open();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('asks first, then deletes the record and goes back to the list', async () => {
    const { rig, navigate, requirement } = await open('YR-0148');
    rig.adapter.setOffline(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Karthik Raman’s requirement?' });
    await within(dialog).findByText(/3 call notes/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(navigate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const again = await screen.findByRole('dialog');
    await within(again).findByText(/3 call notes/);
    fireEvent.click(within(again).getByRole('button', { name: 'Delete requirement' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/requirements'));
    expect(rig.requirements.list({ search: 'YR-0148' })).toHaveLength(0);
    expect(rig.cache.hasPending('requirements', requirement?.id ?? '')).toBe(true);
  });
});

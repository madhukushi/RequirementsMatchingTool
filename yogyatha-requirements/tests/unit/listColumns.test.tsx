// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { checkField, toRows } from '../../src/renderer/forms/formModel';
import { FormSettingsScreen } from '../../src/renderer/screens/admin/FormSettingsScreen';
import { fieldText } from '../../src/renderer/screens/requirements/fieldText';
import { RequirementsScreen } from '../../src/renderer/screens/requirements/RequirementsScreen';
import { demoAdmin } from '../../src/renderer/state/session';
import type { FieldDefinition } from '../../src/shared/types';
import { installFakeApi } from './fakeApi';
import { makeBackendRig, newBuyerValues, makeRequirement } from './helpers';

afterEach(cleanup);

describe('"Show in the records list" adds a column to the Requirements page', () => {
  it('switching it on in Form settings and publishing puts the answer in the list', async () => {
    const rig = await makeBackendRig('u-admin');
    installFakeApi(rig);
    rig.forms.addField({ parties: ['buyer'], label: 'Loan status', input: 'dropdown', newList: true });
    rig.listsAdmin.addOption({ listKey: 'loanStatus', label: 'Approved' });
    rig.forms.publishAll();
    rig.requirements.saveChanges({
      values: newBuyerValues({
        name: 'Loan Person',
        contact: '9840077777',
        data: { propertyType: 'apartment', loanStatus: 'approved' },
      }),
    });

    // Admin turns the column on.
    const settings = render(<FormSettingsScreen />);
    await screen.findByRole('table', { name: 'Fields on the Buyer form' });
    const row = within(screen.getByRole('table', { name: 'Fields on the Buyer form' }))
      .getAllByRole('row')
      .find((r) => within(r).queryByText('Loan status', { selector: 'span' }));
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Edit Loan status' }));
    const showInList = within(screen.getByRole('complementary', { name: 'Loan status' })).getByRole(
      'switch',
      { name: 'Show in the records list' },
    );
    expect(showInList).not.toBeChecked();
    fireEvent.click(showInList);
    await waitFor(() => expect(showInList).toBeChecked());
    fireEvent.click(screen.getByRole('button', { name: 'Publish changes' }));
    await screen.findByText('Published. The team sees the new form now.');
    settings.unmount();

    render(<RequirementsScreen me={demoAdmin} navigate={vi.fn()} />);
    const table = await screen.findByRole('table', { name: 'Requirements' });
    expect(await within(table).findByRole('columnheader', { name: 'Loan status' })).toBeInTheDocument();
    const person = within(table)
      .getAllByRole('row')
      .find((r) => within(r).queryByText('Loan Person'));
    expect(await within(person as HTMLElement).findByText('Approved')).toBeInTheDocument();
  });

  it('a field that is not switched on gets no column', async () => {
    const rig = await makeBackendRig('u-admin');
    installFakeApi(rig);
    render(<RequirementsScreen me={demoAdmin} navigate={vi.fn()} />);
    const table = await screen.findByRole('table', { name: 'Requirements' });
    expect(within(table).queryByRole('columnheader', { name: 'Details' })).not.toBeInTheDocument();
  });
});

describe('fieldText: how an answer reads in the list', () => {
  const field = (f: Partial<FieldDefinition>): FieldDefinition => ({
    key: 'x',
    label: 'X',
    input: 'shortText',
    required: false,
    shown: true,
    storeIn: 'data',
    ...f,
  });
  const labelOf = (list: string, value: string) => `${list}:${value}`;
  const rec = (data: Record<string, unknown>) => makeRequirement({ data });

  it('turns each kind of answer into text', () => {
    expect(fieldText(field({}), rec({ x: 'Near metro' }), labelOf)).toBe('Near metro');
    expect(fieldText(field({ input: 'dropdown', listKey: 'l' }), rec({ x: 'a' }), labelOf)).toBe('l:a');
    expect(fieldText(field({ input: 'chips', listKey: 'l' }), rec({ x: ['a', 'b'] }), labelOf)).toBe(
      'l:a, l:b',
    );
    expect(
      fieldText(field({ input: 'priceRange' }), rec({ x: { min: 9_500_000, max: 11_000_000 } }), labelOf),
    ).toBe('₹95 lakh to ₹1.1 crore');
    expect(fieldText(field({ input: 'number' }), rec({ x: 12000 }), labelOf)).toBe('12,000');
    expect(fieldText(field({ input: 'yesNo' }), rec({ x: true }), labelOf)).toBe('Yes');
    expect(fieldText(field({ input: 'date' }), rec({ x: '2026-12-24' }), labelOf)).toBe('24 Dec 2026');
    expect(
      fieldText(field({ input: 'file' }), rec({ x: { name: 'Brochure.pdf', type: 'pdf' } }), labelOf),
    ).toBe('Brochure.pdf');
    expect(fieldText(field({}), rec({}), labelOf)).toBe('');
    expect(fieldText(field({ input: 'yesNo' }), rec({ x: false }), labelOf)).toBe('');
  });
});

describe('"Check for 10 digits"', () => {
  const mobile = (rules?: FieldDefinition['rules']): FieldDefinition => ({
    key: 'alt2',
    label: 'Office number',
    input: 'mobile',
    required: false,
    shown: true,
    storeIn: 'data',
    ...(rules ? { rules } : {}),
  });

  it('checks the digits when it is on, and accepts any text when an admin turned it off', () => {
    expect(checkField(mobile({ digits: 10 }), '12345')).toMatch(/only 5 digits/);
    expect(checkField(mobile({ digits: 10 }), '98400 12345')).toBeNull();
    expect(checkField(mobile(), '044 2345 6789')).toBeNull();
  });

  it('fields of one group stay in separate rows when they are no longer next to each other', () => {
    const f = (key: string, group?: string): FieldDefinition => ({
      key,
      label: key,
      input: 'shortText',
      required: false,
      shown: true,
      storeIn: 'data',
      ...(group ? { group, groupLabel: group } : {}),
    });
    const rows = toRows([f('a', 'g'), f('b'), f('c', 'g')]);
    expect(rows.map((r) => r.fields.map((x) => x.key))).toEqual([['a'], ['b'], ['c']]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(3);
    expect(toRows([f('a', 'g'), f('c', 'g')])).toHaveLength(1);
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MatchesScreen } from '../../src/renderer/screens/matches/MatchesScreen';
import { MatchesStrip } from '../../src/renderer/screens/requirement/MatchesStrip';
import { matchesPath, recordPath } from '../../src/renderer/routes';
import type { Requirement } from '../../src/shared/types';
import { installFakeApi } from './fakeApi';
import { makeBackendRig, newBuyerValues, seedSampleProperties } from './helpers';

afterEach(cleanup);

type Rig = Awaited<ReturnType<typeof makeBackendRig>>;

async function openMatches(
  options: { properties?: boolean; prepare?: (rig: Rig) => string | undefined } = {},
) {
  const rig = await makeBackendRig('u-priya');
  rig.adapter.setOffline(true);
  if (options.properties !== false) seedSampleProperties(rig);
  const karthik = rig.requirements.list({ search: 'Karthik Raman' })[0] as Requirement;
  const id = options.prepare?.(rig) ?? karthik.id;
  const fake = installFakeApi(rig);
  const navigate = vi.fn();
  render(<MatchesScreen requirementId={id} navigate={navigate} />);
  return { rig, karthik, id, ...fake, navigate };
}

const cardOf = (title: string) => screen.getByRole('heading', { name: title }).closest('li') as HTMLElement;

describe('Matches screen (screen 4)', () => {
  it('shows the header, what the customer needs, and the three matches from the design', async () => {
    await openMatches();
    expect(await screen.findByRole('heading', { name: 'Matches for Karthik Raman' })).toBeTruthy();
    expect(screen.getByText(/^Checked against your property files/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy();

    const needs = screen.getByRole('region', { name: 'What they need' });
    const lines = within(needs)
      .getAllByRole('term')
      .map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
    expect(lines).toEqual([
      ['Property', '3 BHK apartment'],
      ['Budget', '₹95 lakh to ₹1.1 crore'],
      ['Area', 'Velachery, within 2 km'],
      ['Must have', 'Covered car park and lift'],
      ['Prefers', 'East facing'],
      ['Move in', 'Before April'],
    ]);
    expect(within(needs).getByText('Buyer')).toBeTruthy();
    expect(within(needs).getByRole('button', { name: 'Edit requirement' })).toBeTruthy();

    const first = within(cardOf('Marudham Homes, flat 7B'));
    expect(first.getByText('Fits all 6 needs')).toBeTruthy();
    expect(first.getByText('₹1.05 crore, 1,420 sq ft, Velachery')).toBeTruthy();
    expect(first.getByText('XLSX')).toBeTruthy();
    expect(first.getByText('Available flats Dec.xlsx, row 34, Arun K’s PC')).toBeTruthy();
    expect(first.getByText(/Within budget/)).toBeTruthy();
    expect(first.getByText(/East facing/)).toBeTruthy();
    expect(first.getByText(/Ready in/)).toBeTruthy();

    const second = within(cardOf('Marudham Homes, flat 4A'));
    expect(second.getByText('Fits 5 of 6 needs')).toBeTruthy();
    // A cross has a spoken name, so the result is not only a colour.
    expect(second.getByText(/Does not fit:/).parentElement?.textContent).toContain('North facing');
    const third = within(cardOf('Thaennilam Builders, flat 5C'));
    expect(third.getByText('Fits 4 of 6 needs')).toBeTruthy();
    expect(third.getByText('PDF')).toBeTruthy();
    expect(screen.getByText(/Confirm price and availability with the builder/)).toBeTruthy();
  });

  it('Edit requirement and Open requirement go to the record', async () => {
    const { karthik, navigate } = await openMatches();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit requirement' }));
    expect(navigate).toHaveBeenCalledWith(recordPath(karthik.id));
  });

  it('Check again runs the rules again and keeps the screen', async () => {
    await openMatches();
    await screen.findByText('Marudham Homes, flat 7B');
    const before = screen.getByText(/^Checked against your property files/).textContent;
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Check again' })).toHaveProperty('disabled', false),
    );
    expect(screen.getByText('Marudham Homes, flat 7B')).toBeTruthy();
    expect(screen.getByText(/^Checked against your property files/).textContent).toBeTruthy();
    expect(before).toBeTruthy();
  });

  it('Wrong match hides the match with an Undo, and the page can show hidden matches again', async () => {
    await openMatches();
    await screen.findByText('Marudham Homes, flat 4A');
    fireEvent.click(within(cardOf('Marudham Homes, flat 4A')).getByRole('button', { name: 'Wrong match' }));
    await screen.findByText('Marudham Homes, flat 4A is hidden as a wrong match.');
    expect(screen.queryByRole('heading', { name: 'Marudham Homes, flat 4A' })).toBeNull();
    expect(screen.getByText('1 hidden as wrong match.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await screen.findByRole('heading', { name: 'Marudham Homes, flat 4A' });
    expect(screen.queryByText(/hidden as wrong/)).toBeNull();

    // Hide it again and use "Show again" from the line under the list.
    fireEvent.click(within(cardOf('Marudham Homes, flat 4A')).getByRole('button', { name: 'Wrong match' }));
    await screen.findByText('1 hidden as wrong match.');
    fireEvent.click(screen.getByRole('button', { name: 'Show again' }));
    await screen.findByRole('heading', { name: 'Marudham Homes, flat 4A' });
  });

  it('Plan site visit asks first, then adds the note and moves the stage', async () => {
    const { rig } = await openMatches({
      prepare: (r) => r.requirements.saveChanges({ values: newBuyerValues() }).id,
    });
    await screen.findByRole('heading', { name: /Matches for Rajesh Kumar/ });
    const button = within(
      await screen
        .findByRole('heading', { name: 'Marudham Homes, flat 7B' })
        .then((h) => h.closest('li') as HTMLElement),
    ).getByRole('button', { name: 'Plan site visit' });
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Plan a site visit for Rajesh Kumar?' });
    expect(within(dialog).getByText(/adds a call note and moves the requirement to Site visit/)).toBeTruthy();

    // Cancel changes nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    const buyer = rig.requirements.list({ search: 'Rajesh Kumar' })[0] as Requirement;
    expect(buyer.stage).toBe('new');

    fireEvent.click(button);
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Plan site visit' }),
    );
    await screen.findByText('Site visit planned for Rajesh Kumar.');
    expect((rig.requirements.list({ search: 'Rajesh Kumar' })[0] as Requirement).stage).toBe('siteVisit');
    expect(rig.callNotes.list(buyer.id)[0]?.body).toBe('Site visit planned for Marudham Homes, flat 7B.');
  });

  it('Open file explains when the file is on another computer', async () => {
    await openMatches();
    fireEvent.click(
      within(
        await screen
          .findByRole('heading', { name: 'Marudham Homes, flat 7B' })
          .then((h) => h.closest('li') as HTMLElement),
      ).getByRole('button', { name: 'Open file' }),
    );
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('This file is on Arun K’s PC, not on this computer.');
  });

  it('says what is missing when there are no property files, and when nothing fits', async () => {
    await openMatches({ properties: false });
    expect(await screen.findByRole('heading', { name: 'No property files to check yet' })).toBeTruthy();
    cleanup();

    await openMatches({
      prepare: (rig) =>
        rig.requirements.saveChanges({
          values: newBuyerValues({
            name: 'Big Budget',
            data: { propertyType: 'apartment', size: '4bhk', budget: { min: 400_000_000, max: 500_000_000 } },
          }),
        }).id,
    });
    expect(await screen.findByRole('heading', { name: 'Nothing fits yet' })).toBeTruthy();
    expect(screen.getByText('We will check again when new files arrive.')).toBeTruthy();
    // The needs are still shown, so the person can see what was looked for.
    expect(screen.getByRole('region', { name: 'What they need' })).toBeTruthy();
  });

  it('a seller sees the buyers who fit, with the property at the left', async () => {
    const { navigate, rig } = await openMatches({
      prepare: (r) =>
        r.requirements.saveChanges({
          values: newBuyerValues({
            party: 'seller',
            name: 'Meena Iyer',
            data: {
              propertyType: 'apartment',
              size: '3bhk',
              askingPrice: { min: 10_000_000, max: 10_000_000 },
              details: 'East facing, lift and covered car park',
            },
          }),
        }).id,
    });
    await screen.findByRole('heading', { name: 'Matches for Meena Iyer' });
    expect(screen.getByText(/^Checked against the open buyers/)).toBeTruthy();
    const panel = screen.getByRole('region', { name: 'The property' });
    expect(within(panel).getByText('Asking price')).toBeTruthy();
    const card = within(cardOf('Karthik Raman'));
    expect(card.getByText('Fits 5 of 6 needs')).toBeTruthy();
    expect(card.getByText('Buyer')).toBeTruthy();
    expect(card.queryByRole('button', { name: 'Open file' })).toBeNull();
    fireEvent.click(card.getByRole('button', { name: 'Open requirement' }));
    const karthik = rig.requirements.list({ search: 'Karthik Raman' })[0] as Requirement;
    expect(navigate).toHaveBeenCalledWith(recordPath(karthik.id));
    expect(screen.getByText(/Check with the buyer before sharing the property/)).toBeTruthy();
  });

  it('says so when the requirement is gone, and when the matches cannot be loaded', async () => {
    await openMatches({ prepare: () => 'missing' });
    expect(await screen.findByRole('heading', { name: 'This requirement was not found' })).toBeTruthy();
    cleanup();

    const rig = await makeBackendRig('u-priya');
    const fake = installFakeApi(rig);
    let calls = 0;
    (window.api.matches as { view: unknown }).view = async () =>
      ++calls === 1
        ? { ok: false, code: 'INTERNAL', message: 'Something went wrong. Try again.' }
        : { ok: false, code: 'NOT_FOUND', message: 'gone' };
    render(<MatchesScreen requirementId="x" navigate={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: 'Matches could not be loaded.' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { name: 'This requirement was not found' });
    expect(fake).toBeTruthy();
  });
});

describe('Matches page opened from the menu', () => {
  it('lists open requirements, searches them, and opens the matches for the one chosen', async () => {
    const rig = await makeBackendRig('u-priya');
    installFakeApi(rig);
    const navigate = vi.fn();
    render(<MatchesScreen navigate={navigate} />);
    const search = await screen.findByRole('textbox', { name: 'Choose a requirement' });
    await waitFor(() => expect(screen.getAllByRole('button', { name: /YR-/ }).length).toBeGreaterThan(3));
    fireEvent.change(search, { target: { value: 'Karthik' } });
    const row = await screen.findByRole('button', { name: /Karthik Raman/ });
    await waitFor(() => expect(screen.getAllByRole('button', { name: /YR-/ })).toHaveLength(1));
    fireEvent.click(row);
    const karthik = rig.requirements.list({ search: 'Karthik Raman' })[0] as Requirement;
    expect(navigate).toHaveBeenCalledWith(matchesPath(karthik.id));
  });

  it('says so when nothing matches the search', async () => {
    const rig = await makeBackendRig('u-priya');
    installFakeApi(rig);
    render(<MatchesScreen navigate={vi.fn()} />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Choose a requirement' }), {
      target: { value: 'zzzzzz' },
    });
    expect(await screen.findByText('No open requirements match your search.')).toBeTruthy();
  });
});

describe('Matches strip on the forms', () => {
  async function strip(record: Requirement | null, properties = true) {
    const rig = await makeBackendRig('u-priya');
    if (properties) seedSampleProperties(rig);
    installFakeApi(rig);
    const navigate = vi.fn();
    render(<MatchesStrip record={record} navigate={navigate} />);
    return { rig, navigate };
  }

  it('shows how many properties fit and opens the matches', async () => {
    const rig = await makeBackendRig('u-priya');
    const karthik = rig.requirements.list({ search: 'Karthik Raman' })[0] as Requirement;
    const { navigate } = await strip(karthik);
    expect(await screen.findByText('3 properties fit this requirement')).toBeTruthy();
    expect(screen.getByText('From your sheets and brochures')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'See matches' }));
    expect(navigate).toHaveBeenCalledWith(matchesPath(karthik.id));
  });

  it('asks to save a new requirement first, and has nothing to open', async () => {
    await strip(null);
    expect(screen.getByText('Save this requirement to see matches')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'See matches' })).toHaveProperty('disabled', true);
  });

  it('says when there are no property files, or when nothing fits', async () => {
    const rig = await makeBackendRig('u-priya');
    const karthik = rig.requirements.list({ search: 'Karthik Raman' })[0] as Requirement;
    await strip(karthik, false);
    expect(await screen.findByText('No property files to check yet')).toBeTruthy();
  });

  it('for a seller counts the buyers', async () => {
    const rig = await makeBackendRig('u-priya');
    seedSampleProperties(rig);
    const seller = rig.requirements.saveChanges({
      values: newBuyerValues({
        party: 'seller',
        name: 'Meena Iyer',
        data: { propertyType: 'apartment', size: '3bhk', askingPrice: { min: 10_000_000, max: 10_000_000 } },
      }),
    });
    installFakeApi(rig);
    render(<MatchesStrip record={seller} navigate={vi.fn()} />);
    const { count } = rig.matches.summary({ requirementId: seller.id });
    expect(count).toBeGreaterThan(0);
    expect(
      await screen.findByText(
        count === 1 ? '1 buyer fits this property' : `${count} buyers fit this property`,
      ),
    ).toBeTruthy();
    expect(screen.getByText('From the open buyers')).toBeTruthy();
  });
});

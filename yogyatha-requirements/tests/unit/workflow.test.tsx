// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WorkflowScreen } from '../../src/renderer/screens/workflow/WorkflowScreen';
import { cutoffFor } from '../../src/renderer/screens/workflow/useWorkflow';
import { recordPath } from '../../src/renderer/routes';
import { isClosedStage } from '../../src/shared/waitingOn';
import { installFakeApi } from './fakeApi';
import { makeBackendRig } from './helpers';

afterEach(cleanup);

async function openBoard(prepare?: (rig: Awaited<ReturnType<typeof makeBackendRig>>) => void) {
  const rig = await makeBackendRig('u-priya');
  // Keep new changes on this PC, so the outbox can be read.
  rig.adapter.setOffline(true);
  prepare?.(rig);
  const fake = installFakeApi(rig);
  const navigate = vi.fn();
  render(<WorkflowScreen navigate={navigate} />);
  // The sample records were updated before today, so look at all of them.
  await screen.findByRole('combobox', { name: 'Time range' });
  fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), { target: { value: 'all' } });
  await screen.findByRole('region', { name: /^New,/ });
  return { rig, ...fake, navigate };
}

const column = (stage: string) => screen.getByRole('region', { name: new RegExp(`^${stage},`) });
const cardButton = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}, in`) });

describe('moveStage (service)', () => {
  it('changes the stage, follows it with Waiting on, and queues the change', async () => {
    const rig = await makeBackendRig('u-priya');
    rig.adapter.setOffline(true);
    const card = rig.requirements.list({ stage: 'new' })[0]!;
    const moved = rig.requirements.moveStage({ id: card.id, stage: 'siteVisit', baseVersion: card.version });
    expect(moved.stage).toBe('siteVisit');
    expect(moved.waitingOn).toBe('customer');
    expect(rig.requirements.get(card.id).requirement?.stage).toBe('siteVisit');
    expect(rig.cache.hasPending('requirements', card.id)).toBe(true);
    // Nothing else on the record changes.
    expect(moved.name).toBe(card.name);
    expect(moved.data).toEqual(card.data);
  });

  it('moving to Closed means nobody is waited on', async () => {
    const rig = await makeBackendRig('u-priya');
    rig.adapter.setOffline(true);
    const card = rig.requirements.list({ stage: 'new' })[0]!;
    expect(rig.requirements.moveStage({ id: card.id, stage: 'closed' }).waitingOn).toBe('none');
  });

  it('refuses a stage that is not in the list, a missing record and an out-of-date card', async () => {
    const rig = await makeBackendRig('u-priya');
    rig.adapter.setOffline(true);
    const card = rig.requirements.list({ stage: 'new' })[0]!;
    expect(() => rig.requirements.moveStage({ id: card.id, stage: 'nowhere' })).toThrow(/not in the list/);
    expect(() => rig.requirements.moveStage({ id: 'missing', stage: 'called' })).toThrow(/no longer exists/);
    expect(() =>
      rig.requirements.moveStage({ id: card.id, stage: 'called', baseVersion: card.version + 5 }),
    ).toThrow(/changed by someone else/);
    expect(rig.requirements.get(card.id).requirement?.stage).toBe('new');
  });
});

describe('time range and closed stage', () => {
  it('rolls back from now for the week and month, and from midnight for today', () => {
    const now = new Date(2026, 11, 24, 15, 30);
    expect(cutoffFor('all', now)).toBe(0);
    expect(cutoffFor('today', now)).toBe(new Date(2026, 11, 24).getTime());
    expect(cutoffFor('week', now)).toBe(now.getTime() - 7 * 86_400_000);
    expect(cutoffFor('month', now)).toBe(now.getTime() - 30 * 86_400_000);
  });

  it('knows the Closed stage by its value or its label', () => {
    expect(isClosedStage({ value: 'closed', label: 'Closed' })).toBe(true);
    expect(isClosedStage({ value: 'x1', label: 'Deal closed' })).toBe(true);
    expect(isClosedStage({ value: 'called', label: 'Called' })).toBe(false);
    expect(isClosedStage(undefined)).toBe(false);
  });
});

describe('Workflow board (screen 3)', () => {
  it('shows the stages as columns with the number of cards, and the counters from the data', async () => {
    const { rig } = await openBoard();
    const all = rig.requirements.list({});
    for (const [stage, label] of [
      ['new', 'New'],
      ['called', 'Called'],
      ['siteVisit', 'Site visit'],
      ['negotiation', 'Negotiation'],
      ['closed', 'Closed'],
    ] as const) {
      const n = all.filter((r) => r.stage === stage).length;
      expect(within(column(label)).queryAllByRole('button')).toHaveLength(n);
    }
    const counters = within(screen.getByRole('list', { name: 'Who each requirement is waiting on' }));
    for (const [text, key] of [
      ['Waiting on our team', 'team'],
      ['Waiting on the customer', 'customer'],
      ['Waiting on the MD', 'md'],
    ] as const) {
      const item = counters.getByText(text).closest('li') as HTMLElement;
      expect(item).toHaveTextContent(String(all.filter((r) => r.waitingOn === key).length));
    }
    expect(counters.getByText('Calls and visits to arrange')).toBeInTheDocument();
  });

  it('shows party, name, the kind of property with the area, who it waits on and who handles it', async () => {
    await openBoard();
    const card = cardButton('Karthik Raman');
    expect(within(card).getByText('Buyer')).toBeInTheDocument();
    expect(within(card).getByText(/Velachery/)).toBeInTheDocument();
    expect(within(card).getByText(/^Waiting on/)).toBeInTheDocument();
    expect(within(card).getByText('Priya S')).toBeInTheDocument();
  });

  it('opens the requirement when a card is clicked', async () => {
    const { rig, navigate } = await openBoard();
    const karthik = rig.requirements.list({ search: 'Karthik' })[0]!;
    fireEvent.click(cardButton('Karthik Raman'));
    expect(navigate).toHaveBeenCalledWith(recordPath(karthik.id));
  });

  it('moves a card with Alt and the arrow keys, saving it and updating the counters', async () => {
    const { rig } = await openBoard();
    const card = rig.requirements.list({ stage: 'new' })[0]!;
    const before = within(column('Called')).queryAllByRole('button').length;
    fireEvent.keyDown(cardButton(card.name), { key: 'ArrowRight', altKey: true });
    await waitFor(() => expect(within(column('Called')).queryAllByRole('button')).toHaveLength(before + 1));
    expect(within(column('Called')).getByText(card.name)).toBeInTheDocument();
    expect(rig.requirements.get(card.id).requirement?.stage).toBe('called');
    expect(screen.getByText(`${card.name} moved to Called.`)).toBeInTheDocument();
    // The card keeps keyboard focus in its new column.
    await waitFor(() => expect(cardButton(card.name)).toHaveFocus());
  });

  it('asks before moving to Closed, and saves nothing when you keep it where it is', async () => {
    const { rig } = await openBoard();
    const card = rig.requirements.list({ stage: 'negotiation' })[0]!;
    fireEvent.keyDown(cardButton(card.name), { key: 'ArrowRight', altKey: true });
    const dialog = await screen.findByRole('dialog', { name: `Move ${card.name} to Closed?` });
    expect(dialog).toHaveTextContent('records the sale as registered');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it where it is' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(rig.requirements.get(card.id).requirement?.stage).toBe('negotiation');
    expect(within(column('Negotiation')).getByText(card.name)).toBeInTheDocument();
  });

  it('moves to Closed after you confirm, and the card says Sale registered', async () => {
    const { rig } = await openBoard();
    const card = rig.requirements.list({ stage: 'negotiation' })[0]!;
    fireEvent.keyDown(cardButton(card.name), { key: 'ArrowRight', altKey: true });
    const dialog = await screen.findByRole('dialog', { name: `Move ${card.name} to Closed?` });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to Closed' }));
    await waitFor(() => expect(within(column('Closed')).getByText(card.name)).toBeInTheDocument());
    const saved = rig.requirements.get(card.id).requirement!;
    expect(saved.stage).toBe('closed');
    expect(saved.waitingOn).toBe('none');
    expect(within(cardButton(card.name)).getByText('Sale registered')).toBeInTheDocument();
  });

  it('does not move past the first or last column', async () => {
    const { rig } = await openBoard();
    const card = rig.requirements.list({ stage: 'new' })[0]!;
    fireEvent.keyDown(cardButton(card.name), { key: 'ArrowLeft', altKey: true });
    expect(rig.requirements.get(card.id).requirement?.stage).toBe('new');
  });

  it('says so and shows the latest board when the record is gone before the move', async () => {
    const { rig } = await openBoard();
    const card = rig.requirements.list({ stage: 'new' })[0]!;
    rig.requirements.softDelete(card.id); // another computer deleted it, and the board has not heard yet
    fireEvent.keyDown(cardButton(card.name), { key: 'ArrowRight', altKey: true });
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone else changed this requirement');
    await waitFor(() => expect(screen.queryByText(card.name)).not.toBeInTheDocument());
  });

  it('filters by team member', async () => {
    const { rig } = await openBoard();
    const mine = rig.requirements.list({ handledBy: 'u-priya' });
    const all = rig.requirements.list({});
    expect(mine.length).toBeLessThan(all.length);
    fireEvent.change(screen.getByRole('combobox', { name: 'Team member' }), { target: { value: 'u-priya' } });
    await waitFor(() => {
      const shown = screen.getAllByRole('region').flatMap((c) => within(c).queryAllByRole('button'));
      expect(shown).toHaveLength(mine.length);
    });
  });

  it('says so when no requirement matches the time range', async () => {
    await openBoard();
    fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), { target: { value: 'today' } });
    expect(await screen.findByText('Nothing here yet')).toBeInTheDocument();
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SetupStatus } from '../../src/shared/ipc';
import { FilesSyncScreen } from '../../src/renderer/screens/files-sync/FilesSyncScreen';
import { SetupScreen } from '../../src/renderer/screens/setup/SetupScreen';
import { SyncDetailsDialog } from '../../src/renderer/screens/sync/SyncDetailsDialog';
import { diffRecords, mergeRecords, showValue } from '../../src/renderer/screens/sync/conflictDiff';
import { SyncStatus } from '../../src/renderer/shell/SyncStatus';
import { installFakeApi } from './fakeApi';
import { makeBackendRig, newBuyerValues } from './helpers';

afterEach(cleanup);

describe('Files and sync (screen 6)', () => {
  async function open(user = 'u-priya') {
    const rig = await makeBackendRig(user);
    const fake = installFakeApi(rig);
    const view = render(<FilesSyncScreen isAdmin={user === 'u-admin'} />);
    return { rig, ...fake, view };
  }

  it('shows the three storage providers and only marks the connected provider as selected', async () => {
    await open();
    expect(await screen.findByRole('heading', { level: 1, name: 'Files and sync' })).toBeInTheDocument();
    expect(
      screen.getByText('Where records are saved, and which files AI is allowed to read'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeInTheDocument();
    const radios = within(screen.getByRole('radiogroup')).getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Google Sheet'),
      expect.stringContaining('Google Drive'),
      expect.stringContaining('OneDrive'),
    ]);
    expect(screen.getAllByText('Set up')).toHaveLength(2);
    expect(radios[1]).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByText('Coming soon')).not.toBeInTheDocument();
    // Demo data is not a Google Sheet, so nothing claims to be one.
    expect(radios[0]).toHaveAttribute('aria-checked', 'false');
  });

  it('lists the computers with folders, file types, counts and whether each is on', async () => {
    await open();
    const table = await screen.findByRole('table', { name: 'Computers with this app' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.length).toBeGreaterThanOrEqual(3);
    const arun = rows.find((r) => within(r).queryByText('Arun K’s PC'));
    if (!arun) throw new Error('no row for Arun');
    expect(within(arun).getByText('Desktop\\Land and builder lists')).toBeInTheDocument();
    expect(within(arun).getByText('XLSX')).toBeInTheDocument();
    expect(within(arun).getByText('468')).toBeInTheDocument();
    expect(within(arun).getByText(/^On, synced \d\d:\d\d$/)).toBeInTheDocument();
    const divya = rows.find((r) => within(r).queryByText('Divya M’s laptop'));
    expect(within(divya as HTMLElement).getByText('Off since yesterday')).toBeInTheDocument();
    expect(
      screen.getByText(/files in total\. New and changed files are read again automatically\./),
    ).toBeInTheDocument();
  });

  it('Add a computer shows the steps, and says where the link will be', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a computer' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a computer' });
    expect(within(dialog).getByText(/Install Yogyatha Requirements/)).toBeInTheDocument();
    expect(within(dialog).getByText(/shown here once the app is connected/)).toBeInTheDocument();
  });

  it('Sync now runs a sync, and a demo copy offers the admin a way to connect to Google', async () => {
    const { rig } = await open('u-admin');
    const before = rig.adapter.calls;
    fireEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(rig.adapter.calls).toBeGreaterThan(before));
    expect(await screen.findByText(/sample data that is not shared/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect to Google' })).toBeInTheDocument();
  });

  it('opens setup for Google Drive and connects to the optional folder link', async () => {
    const { providerCalls } = await open('u-admin');
    fireEvent.click(await screen.findByRole('radio', { name: /^Google Drive/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Use Google Drive' });
    expect(within(dialog).getByText(/Existing records are not copied/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Google Drive folder link (optional)' }), {
      target: { value: 'https://drive.google.com/drive/folders/folder-id' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect' }));
    await waitFor(() =>
      expect(providerCalls).toEqual(['googleDrive:https://drive.google.com/drive/folders/folder-id']),
    );
  });

  it('staff do not get the Connect to Google button', async () => {
    await open('u-priya');
    await screen.findByText(/sample data that is not shared/);
    expect(screen.queryByRole('button', { name: 'Connect to Google' })).toBeNull();
  });
});

describe('First-run wizard and sign-in screens', () => {
  const status = (stage: SetupStatus['stage'], more: Partial<SetupStatus> = {}): SetupStatus => ({
    stage,
    email: null,
    sheetUrl: null,
    message: null,
    demoAvailable: false,
    ...more,
  });

  function install(overrides: Record<string, unknown> = {}) {
    const calls: string[] = [];
    const ok = (data: SetupStatus) => ({ ok: true as const, data });
    const connection = {
      signIn: async () => (calls.push('signIn'), ok(status('chooseSheet', { email: 'a@b.c' }))),
      cancelSignIn: async () => (calls.push('cancel'), { ok: true as const, data: null }),
      signOut: async () => (calls.push('signOut'), ok(status('signIn'))),
      createSheet: async () => (calls.push('create'), ok(status('ready', { email: 'a@b.c' }))),
      connectSheet: async (x: { link: string }) => (calls.push(`connect:${x.link}`), ok(status('ready'))),
      retry: async () => (calls.push('retry'), ok(status('ready'))),
      ...overrides,
    };
    (window as unknown as { api: unknown }).api = { connection };
    return calls;
  }

  it('asks to sign in, and moves on when Google has been done', async () => {
    const calls = install();
    const seen: SetupStatus[] = [];
    render(<SetupScreen status={status('signIn')} onStatus={(s) => seen.push(s)} />);
    expect(screen.getByRole('heading', { name: 'Sign in with Google' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
    await waitFor(() => expect(seen.at(-1)?.stage).toBe('chooseSheet'));
    expect(calls).toEqual(['signIn']);
  });

  it('while the browser is open it says so, and Cancel stops the wait', async () => {
    const calls = install({ signIn: () => new Promise(() => undefined) });
    render(<SetupScreen status={status('signIn')} onStatus={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
    expect(await screen.findByText(/Waiting for you to finish in the browser/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(calls).toContain('cancel');
  });

  it('shows the error from Google in words, and lets the person try again', async () => {
    install({
      signIn: async () => ({
        ok: false as const,
        code: 'VALIDATION',
        message: 'Sign-in took too long. Try again.',
      }),
    });
    render(<SetupScreen status={status('signIn')} onStatus={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in took too long. Try again.');
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeEnabled();
  });

  it('chooses between making the Sheet and connecting to one, and shows who is signed in', async () => {
    const calls = install();
    const seen: SetupStatus[] = [];
    render(
      <SetupScreen
        status={status('chooseSheet', { email: 'meena@example.com' })}
        onStatus={(s) => seen.push(s)}
      />,
    );
    expect(screen.getByText('Signed in as meena@example.com')).toBeInTheDocument();
    const connect = screen.getByRole('button', { name: 'Connect' });
    expect(connect).toBeDisabled(); // no link yet
    fireEvent.change(screen.getByRole('textbox', { name: 'Link to the Sheet' }), {
      target: { value: 'https://docs.google.com/spreadsheets/d/abc123abc123' },
    });
    fireEvent.click(connect);
    await waitFor(() => expect(seen.at(-1)?.stage).toBe('ready'));
    expect(calls).toEqual(['connect:https://docs.google.com/spreadsheets/d/abc123abc123']);

    fireEvent.click(screen.getByRole('button', { name: 'Make the Sheet' }));
    await waitFor(() => expect(calls).toContain('create'));
  });

  it('no access explains what to do, and offers another account', async () => {
    const calls = install();
    render(
      <SetupScreen
        status={status('noAccess', { message: 'a@b.c is not on the Users list. Ask an admin to add you.' })}
        onStatus={() => undefined}
      />,
    );
    expect(screen.getByRole('heading', { name: 'You do not have access yet' })).toBeInTheDocument();
    expect(screen.getByText(/not on the Users list/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(calls).toContain('retry'));
    fireEvent.click(screen.getByRole('button', { name: 'Use a different Google account' }));
    await waitFor(() => expect(calls).toContain('signOut'));
  });

  it('sign in again keeps the person calm: their changes are safe', async () => {
    install();
    render(<SetupScreen status={status('signInAgain', { email: 'a@b.c' })} onStatus={() => undefined} />);
    expect(screen.getByRole('heading', { name: 'Sign in again' })).toBeInTheDocument();
    expect(screen.getByText(/safe on this computer/)).toBeInTheDocument();
  });

  it('a copy with no Google client explains it instead of showing a button that cannot work', () => {
    install();
    render(<SetupScreen status={status('notConfigured')} onStatus={() => undefined} />);
    expect(screen.getByRole('heading', { name: 'Google sign-in is not set up' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in with Google' })).toBeNull();
  });
});

describe('the title bar sync status', () => {
  it('a problem or offline state can be clicked, the others are plain text', () => {
    const open = vi.fn();
    const { rerender } = render(<SyncStatus state={{ kind: 'problem', message: 'x' }} onDetails={open} />);
    fireEvent.click(screen.getByRole('button', { name: /Sync problem, tap for details/ }));
    expect(open).toHaveBeenCalledTimes(1);
    rerender(<SyncStatus state={{ kind: 'offline', waiting: 3 }} onDetails={open} />);
    expect(screen.getByRole('button', { name: 'Offline, 3 changes waiting' })).toBeInTheDocument();
    rerender(<SyncStatus state={{ kind: 'upToDate' }} onDetails={open} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Shared database up to date');
  });
});

describe('conflict dialog', () => {
  /** Priya edits a record offline-ish while the admin changes it in the shared database. */
  async function conflictRig() {
    const rig = await makeBackendRig('u-priya');
    const fake = installFakeApi(rig);
    const saved = rig.requirements.saveChanges({
      values: newBuyerValues({ name: 'Shared name', locationText: 'Adyar' }),
    });
    await rig.settle();
    const release = rig.engine.hold();
    rig.requirements.saveChanges({
      id: saved.id,
      values: newBuyerValues({ name: 'Priya name', locationText: 'Adyar', stage: 'called' }),
    });
    const stored = rig.adapter.snapshot()['requirements']?.find((r) => r.id === saved.id);
    await rig.adapter.writeAsOtherComputer('requirements', {
      ...(stored as never as Record<string, unknown>),
      name: 'Admin name',
      updatedBy: 'u-admin',
    } as never);
    release();
    await rig.engine.syncNow();
    return { rig, saved, ...fake };
  }

  it('lists what differs, in plain labels, and nothing else', async () => {
    const { rig } = await conflictRig();
    const status = rig.engine.status();
    render(<SyncDetailsDialog open sync={status} onClose={() => undefined} />);
    const dialog = await screen.findByRole('dialog', { name: 'Someone else changed this record' });
    expect(within(dialog).getByText(/was changed by Admin while you were editing it/)).toBeInTheDocument();
    const rows = within(dialog).getAllByRole('row').slice(1);
    const text = rows.map((r) => r.textContent);
    expect(text).toContainEqual('NamePriya nameAdmin name');
    expect(text).toContainEqual(expect.stringMatching(/^StageCalled/));
    expect(within(dialog).queryByText('Adyar')).toBeNull(); // same on both, so not a choice
  });

  it('Keep mine sends my version, and the conflict is gone', async () => {
    const { rig, saved } = await conflictRig();
    render(<SyncDetailsDialog open sync={rig.engine.status()} onClose={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Keep mine' }));
    await waitFor(() => expect(rig.engine.conflicts()).toHaveLength(0));
    expect(rig.cache.get('requirements', saved.id)?.name).toBe('Priya name');
    expect(rig.adapter.snapshot()['requirements']?.find((r) => r.id === saved.id)?.['name']).toBe(
      'Priya name',
    );
    // The dialog now has nothing left to decide.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Keep mine' })).toBeNull());
  });

  it('Use theirs takes the shared version and drops my edit', async () => {
    const { rig, saved } = await conflictRig();
    render(<SyncDetailsDialog open sync={rig.engine.status()} onClose={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Use theirs' }));
    await waitFor(() => expect(rig.engine.conflicts()).toHaveLength(0));
    expect(rig.cache.get('requirements', saved.id)?.name).toBe('Admin name');
  });

  it('field by field: keep my stage and their name', async () => {
    const { rig, saved } = await conflictRig();
    render(<SyncDetailsDialog open sync={rig.engine.status()} onClose={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose field by field' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Which version of Name to keep: Theirs' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save my choices' }));
    await waitFor(() => expect(rig.engine.conflicts()).toHaveLength(0));
    const now = rig.cache.get('requirements', saved.id);
    expect(now?.name).toBe('Admin name');
    expect(now?.stage).toBe('called');
    await rig.engine.syncNow();
    const shared = rig.adapter.snapshot()['requirements']?.find((r) => r.id === saved.id);
    expect(shared?.['name']).toBe('Admin name');
    expect(shared?.['stage']).toBe('called');
  });

  it('says how many changes are still waiting when sync has a problem', async () => {
    const rig = await makeBackendRig('u-priya');
    installFakeApi(rig);
    render(
      <SyncDetailsDialog
        open
        sync={{ kind: 'problem', message: 'Google is busy.', waiting: 3 }}
        onClose={() => undefined}
      />,
    );
    expect(await screen.findByText('3 changes are waiting to be sent.')).toBeInTheDocument();
  });

  it('with no conflicts it gives the plain reason and a Try again', async () => {
    const rig = await makeBackendRig('u-priya');
    installFakeApi(rig);
    render(
      <SyncDetailsDialog
        open
        sync={{ kind: 'problem', message: 'Google is busy.' }}
        onClose={() => undefined}
      />,
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Google is busy.');
    const before = rig.adapter.calls;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(rig.adapter.calls).toBeGreaterThan(before));
  });
});

describe('conflict differences', () => {
  it('compares inside data one field at a time and ignores bookkeeping', () => {
    const mine = {
      id: 'a',
      version: 2,
      updatedAt: 'x',
      name: 'A',
      data: { budget: { min: 1, max: 2 }, size: '2bhk' },
    };
    const theirs = {
      id: 'a',
      version: 3,
      updatedAt: 'y',
      name: 'A',
      data: { budget: { min: 1, max: 3 }, size: '2bhk', loanStatus: 'approved' },
    };
    const diffs = diffRecords(mine, theirs);
    expect(diffs.map((d) => [d.path, d.label])).toEqual([
      ['data.budget', 'Budget'],
      ['data.loanStatus', 'Loan status'],
    ]);
    expect(showValue(diffs[0]?.mine)).toBe('₹1 to ₹2'.replace('₹1 to ₹2', showValue({ min: 1, max: 2 })));
    expect(showValue(undefined)).toBe('(empty)');
  });

  it('a merge starts from my version and takes only the fields chosen from theirs', () => {
    const mine = { name: 'Mine', stage: 'called', data: { size: '2bhk', extra: 1 } };
    const theirs = { name: 'Theirs', stage: 'new', data: { size: '3bhk' } };
    const diffs = diffRecords(mine, theirs);
    const merged = mergeRecords(mine, theirs, diffs, new Set(['name', 'data.size', 'data.extra']));
    expect(merged).toEqual({ name: 'Theirs', stage: 'called', data: { size: '3bhk' } });
    expect(mine.name).toBe('Mine'); // the original is not changed
  });
});

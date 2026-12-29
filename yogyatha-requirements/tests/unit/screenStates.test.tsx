// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { FormSettingsScreen } from '../../src/renderer/screens/admin/FormSettingsScreen';
import { FilesSyncScreen } from '../../src/renderer/screens/files-sync/FilesSyncScreen';
import { MatchesScreen } from '../../src/renderer/screens/matches/MatchesScreen';
import { RequirementScreen } from '../../src/renderer/screens/requirement/RequirementScreen';
import { RequirementsScreen } from '../../src/renderer/screens/requirements/RequirementsScreen';
import { WorkflowScreen } from '../../src/renderer/screens/workflow/WorkflowScreen';
import { demoAdmin, demoStaff } from '../../src/renderer/state/session';
import { installFakeApi } from './fakeApi';
import { makeBackendRig, seedSampleProperties } from './helpers';

afterEach(cleanup);

type Api = ReturnType<typeof installFakeApi>['api'];
const failed = () =>
  Promise.resolve({ ok: false, code: 'INTERNAL', message: 'Something went wrong. Try again.' }) as never;
const navigate = () => undefined;

/** Each screen, the call it opens with, and something that shows once it works. */
const screens: {
  name: string;
  view: (id: string) => ReactElement;
  breakIt: (api: Api) => () => void;
  shows: RegExp;
}[] = [
  {
    name: 'Requirements',
    view: () => <RequirementsScreen me={demoStaff} navigate={navigate} />,
    breakIt: (api) => swap(api.requirements, 'list'),
    shows: /30 records in the shared database/,
  },
  {
    name: 'Requirement form',
    view: (id) => <RequirementScreen id={id} me={demoStaff} navigate={navigate} />,
    breakIt: (api) => swap(api.forms, 'get'),
    shows: /Requirement YR-0148/,
  },
  {
    name: 'Workflow',
    view: () => <WorkflowScreen navigate={navigate} />,
    breakIt: (api) => swap(api.requirements, 'list'),
    shows: /Waiting on the MD|Nothing here yet/,
  },
  {
    name: 'Matches, choose',
    view: () => <MatchesScreen navigate={navigate} />,
    breakIt: (api) => swap(api.requirements, 'list'),
    shows: /Karthik Raman/,
  },
  {
    name: 'Matches',
    view: (id) => <MatchesScreen requirementId={id} navigate={navigate} />,
    breakIt: (api) => swap(api.matches, 'view'),
    shows: /Wrong match/,
  },
  {
    name: 'Files and sync',
    view: () => <FilesSyncScreen isAdmin />,
    breakIt: (api) => swap(api.files, 'overview'),
    shows: /Add a computer/,
  },
  {
    name: 'Form settings',
    view: () => <FormSettingsScreen />,
    breakIt: (api) => swap(api.forms, 'adminAll'),
    shows: /GPS URL/,
  },
];

function swap<T extends object, K extends keyof T>(on: T, key: K): () => void {
  const real = on[key];
  on[key] = failed as unknown as T[K];
  return () => {
    on[key] = real;
  };
}

describe('every screen', () => {
  it.each(screens)('$name: a failed load says so, and Try again brings it back', async (s) => {
    const rig = await makeBackendRig('u-admin');
    seedSampleProperties(rig); // Matches has nothing to show without property files
    const { api } = installFakeApi(rig);
    const mend = s.breakIt(api);
    const id = rig.requirements.list({ search: 'YR-0148' })[0]?.id ?? '';
    render(s.view(id));
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
    mend();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect((await screen.findAllByText(s.shows)).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument());
  });

  it.each(screens)('$name: works with no internet, from the copy on this PC', async (s) => {
    const rig = await makeBackendRig('u-admin');
    seedSampleProperties(rig);
    installFakeApi(rig);
    rig.adapter.setOffline(true);
    render(s.view(rig.requirements.list({ search: 'YR-0148' })[0]?.id ?? ''));
    expect((await screen.findAllByText(s.shows)).length).toBeGreaterThan(0);
  });
});

describe('the requirement form from the keyboard', () => {
  async function open() {
    const rig = await makeBackendRig('u-priya');
    installFakeApi(rig);
    render(<RequirementScreen me={demoStaff} navigate={navigate} />);
    await screen.findByRole('radiogroup', { name: 'This is for' });
    return rig;
  }

  it('Ctrl+S runs Save, which keeps the record on this PC and shares nothing', async () => {
    const rig = await open();
    const shared = rig.requirements.list().length;
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Half typed' } });
    const notPrevented = fireEvent.keyDown(document.body, { key: 's', ctrlKey: true });
    expect(notPrevented).toBe(false); // the browser's own Save page does not open
    await waitFor(() => expect(rig.requirements.drafts()).toHaveLength(1));
    const [draft] = rig.requirements.drafts();
    expect(rig.requirements.get(draft?.id ?? '').draft?.values).toMatchObject({ name: 'Half typed' });
    expect(rig.requirements.list()).toHaveLength(shared);
  });

  it('other keys with S do not save', async () => {
    const rig = await open();
    fireEvent.keyDown(document.body, { key: 's' });
    fireEvent.keyDown(document.body, { key: 'S', ctrlKey: true, shiftKey: true });
    await Promise.resolve();
    expect(rig.requirements.drafts()).toHaveLength(0);
  });

  it('a click on a row label goes to its field, Location too', async () => {
    await open();
    expect(screen.getByRole('combobox', { name: 'Location' })).toHaveAttribute('id', 'field-location');
    expect(screen.getByText('Location').closest('label')).toHaveAttribute('for', 'field-location');
  });

  it('a dropdown that was forgotten is marked, says so and takes the focus', async () => {
    await open();
    for (const [name, value] of [
      ['Name', 'Rajesh Kumar'],
      ['Contact', '9840000999'],
    ] as const)
      fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Location' }), { target: { value: 'Adyar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const property = screen.getByRole('combobox', { name: 'Property type' });
    await waitFor(() => expect(property).toHaveFocus());
    expect(property).toHaveAttribute('aria-invalid', 'true');
    expect(property).toHaveAccessibleDescription('Property type is required');
  });
});

it('the window is named after the page', async () => {
  const rig = await makeBackendRig('u-admin');
  installFakeApi(rig);
  render(<RequirementsScreen me={demoAdmin} navigate={navigate} />);
  await screen.findByText(/30 records/);
  expect(document.title).toBe('Requirements - Yogyatha Requirements');
});

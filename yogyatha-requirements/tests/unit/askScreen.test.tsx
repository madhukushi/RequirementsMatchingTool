// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AskAiScreen } from '../../src/renderer/screens/ask-ai/AskAiScreen';
import { placesText } from '../../src/renderer/screens/ask-ai/groupSources';
import { AiCard } from '../../src/renderer/screens/files-sync/AiCard';
import { AiSearchBar } from '../../src/renderer/shell/AiSearchBar';
import { useAsk } from '../../src/renderer/state/ask';
import { installFakeApi } from './fakeApi';
import { makeBackendRig, seedSampleProperties } from './helpers';

beforeEach(() => void vi.spyOn(console, 'info').mockImplementation(() => undefined));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open(reply?: string) {
  const rig = await makeBackendRig('u-priya');
  seedSampleProperties(rig);
  if (reply !== undefined)
    rig.ctx.ai = {
      status: () => Promise.resolve({ state: 'ready', model: 'fake' }),
      complete: () => Promise.resolve(reply),
      download: () => Promise.resolve(),
    };
  rig.advanceDays(30); // the sample computers were last seen on the real date
  const fake = installFakeApi(rig);
  useAsk.getState().reset();
  const navigate = vi.fn();
  render(<AskAiScreen navigate={navigate} />);
  return { rig, navigate, ...fake };
}
function ask(question: string) {
  fireEvent.change(screen.getByRole('textbox', { name: /Ask about a customer/ }), {
    target: { value: question },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
}

describe('Ask AI (screen 5)', () => {
  it('shows the AI sentence, the table, the files used and the warnings', async () => {
    await open(JSON.stringify({ answer: 'Plot 18 is the largest, at 3 grounds.', sources: ['S1'] }));
    ask('Which land above 2 grounds do we have near Sholinganallur?');
    expect(await screen.findByText('Plot 18 is the largest, at 3 grounds.')).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Results' });
    expect(within(table).getByRole('columnheader', { name: 'Asking price' })).toBeTruthy();
    expect(within(table).getByText('Plot 18, Sholinganallur')).toBeTruthy();
    const files = screen.getByRole('region', { name: 'Files used in this answer' });
    expect(within(files).getByText('Row 22, on Arun K’s PC')).toBeTruthy();
    expect(
      screen.getByText(
        /Only this computer’s files were searched\..* is off, so its 83 files were not checked/,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/AI is not available/)).toBeNull();
  });

  it('shows keyword results with the notice when there is no AI', async () => {
    await open();
    ask('land near Sholinganallur');
    expect(await screen.findByText('AI is not available. Showing keyword results.')).toBeTruthy();
    expect(screen.getByText('Plot 18, Sholinganallur')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Land list.xlsx' }));
    expect((await screen.findByRole('alert')).textContent).toContain('This file is on Arun K’s PC');
  });

  it('says it found nothing, and New question clears the page', async () => {
    await open();
    ask('zzqq');
    expect(await screen.findByText(/I could not find this/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New question' }));
    expect(screen.getByText(/Ask a question in your own words/)).toBeTruthy();
  });

  it('offers three questions and runs one', async () => {
    const { navigate } = await open();
    expect(await screen.findByRole('button', { name: 'Which builders have 3 BHK ready?' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /^Draft a reply to / }));
    fireEvent.click((await screen.findAllByRole('button', { name: /^Open / }))[0] as HTMLElement);
    expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/^\/requirement\//));
  });

  it('matches with buyers, and copies the answer', async () => {
    await open();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    ask('3 BHK flats in Velachery');
    fireEvent.click(await screen.findByRole('button', { name: 'Copy answer' }));
    expect(await screen.findByText('Answer copied.')).toBeTruthy();
    expect(writeText.mock.calls[0]?.[0]).toContain('Marudham Homes, flat 7B');
    fireEvent.click(screen.getByRole('button', { name: 'Match with buyers' }));
    expect(await screen.findByRole('columnheader', { name: 'Needs met' })).toBeTruthy();
    expect(within(screen.getByRole('table')).getByText('Karthik Raman')).toBeTruthy();
  });

  it('joins the places in one file', () => {
    expect(placesText(['row 22', 'row 18'])).toBe('Rows 18 and 22');
    expect(placesText(['page 3'])).toBe('Page 3');
    expect(placesText(['Plots, rows 2 to 8', 'page 1'])).toBe('Plots, rows 2 to 8; page 1');
  });
});

describe('search bar and set-up', () => {
  it('Ctrl+K moves to the bar, and Enter asks', () => {
    const onAsk = vi.fn();
    render(<AiSearchBar onAsk={onAsk} />);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const box = screen.getByRole('searchbox');
    expect(document.activeElement).toBe(box);
    fireEvent.change(box, { target: { value: ' villas ' } });
    fireEvent.submit(box);
    expect(onAsk).toHaveBeenCalledWith('villas');
  });

  it('shows an admin how to set up the AI, and tells staff to ask one', async () => {
    installFakeApi(await makeBackendRig('u-admin'));
    render(<AiCard isAdmin />);
    expect(await screen.findByRole('button', { name: 'Get Ollama' })).toBeTruthy();
    cleanup();
    render(<AiCard isAdmin={false} />);
    await waitFor(() => expect(screen.getByText(/Ask an admin to set this up/)).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Get Ollama' })).toBeNull();
  });
});

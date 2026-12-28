import { create } from 'zustand';
import type { AskAnswer, AskFound } from '../../shared/ask';
import type { IpcResult } from '../../shared/ipc';
import { strings } from '../strings';

interface AskState {
  /** finding = reading the records and files. thinking = the rows are shown and the AI is writing. */
  phase: 'idle' | 'finding' | 'thinking' | 'done' | 'error';
  question: string;
  found: AskFound | null;
  answer: AskAnswer | null;
  error: string | null;
  ask: (question: string) => Promise<void>;
  matchBuyers: () => Promise<void>;
  /** "New question": clears the page and stops the AI. */
  reset: () => void;
}

/** Kept outside the page, so the answer is still there after opening a record, and the search bar can ask from anywhere. */
export const useAsk = create<AskState>((set, get) => {
  let run = 0;

  async function show(question: string, find: () => Promise<IpcResult<AskFound>>) {
    const mine = ++run;
    set({ phase: 'finding', question, found: null, answer: null, error: null });
    const res = await find();
    if (mine !== run) return;
    if (!res.ok) {
      set({ phase: 'error', error: res.message || strings.ask.failed });
      return;
    }
    set({ found: res.data, phase: res.data.wantsAi ? 'thinking' : 'done' });
    if (!res.data.wantsAi) return;
    const said = await window.api.ask.explain(res.data.id);
    if (mine !== run) return;
    set({ phase: 'done', answer: said.ok ? said.data : { status: 'unavailable' } });
  }

  return {
    phase: 'idle',
    question: '',
    found: null,
    answer: null,
    error: null,
    async ask(question) {
      const q = question.trim();
      if (q) await show(q, () => window.api.ask.find({ question: q }));
    },
    async matchBuyers() {
      const { found } = get();
      if (found) await show(strings.ask.matchWithBuyers, () => window.api.ask.matchBuyers(found.id));
    },
    reset() {
      run += 1;
      void window.api.ask.cancel();
      set({ phase: 'idle', question: '', found: null, answer: null, error: null });
    },
  };
});

import { useCallback, useEffect, useState } from 'react';
import type { MatchCard, MatchesView } from '../../../shared/matches';

type Phase = 'loading' | 'ready' | 'notFound' | 'error';

/**
 * Loads the matches for one requirement. The main process keeps the last result and rebuilds it when the record or the
 * files changed, so opening the screen is quick. "Check again" runs the rules now.
 */
export function useMatches(requirementId: string) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [view, setView] = useState<MatchesView | null>(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string; undo?: MatchCard } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void window.api.matches.view(requirementId).then((res) => {
      if (!active) return;
      if (res.ok) {
        setView(res.data);
        setPhase('ready');
      } else {
        setError(res.message);
        setPhase(res.code === 'NOT_FOUND' ? 'notFound' : 'error');
      }
    });
    return () => {
      active = false;
    };
  }, [requirementId, attempt]);

  const retry = useCallback(() => {
    setPhase('loading');
    setAttempt((n) => n + 1);
  }, []);

  const checkAgain = useCallback(async () => {
    setChecking(true);
    setNotice(null);
    const res = await window.api.matches.check(requirementId);
    setChecking(false);
    if (res.ok) setView(res.data);
    else setNotice({ kind: 'error', text: res.message });
  }, [requirementId]);

  const markWrong = useCallback(
    async (card: MatchCard, wrong: boolean, message: string) => {
      const res = await window.api.matches.markWrong({ requirementId, targetId: card.targetId, wrong });
      if (!res.ok) {
        setNotice({ kind: 'error', text: res.message });
        return;
      }
      setView(res.data);
      setNotice(wrong ? { kind: 'ok', text: message, undo: card } : null);
    },
    [requirementId],
  );

  const showHidden = useCallback(async () => {
    const res = await window.api.matches.showHidden(requirementId);
    if (res.ok) {
      setView(res.data);
      setNotice(null);
    } else setNotice({ kind: 'error', text: res.message });
  }, [requirementId]);

  const openFile = useCallback(async (propertyId: string) => {
    const res = await window.api.matches.openFile(propertyId);
    setNotice(res.ok ? null : { kind: 'error', text: res.message });
  }, []);

  const planVisit = useCallback(
    async (targetId: string, doneText: string): Promise<boolean> => {
      const res = await window.api.matches.planSiteVisit({ requirementId, targetId });
      setNotice(res.ok ? { kind: 'ok', text: doneText } : { kind: 'error', text: res.message });
      return res.ok;
    },
    [requirementId],
  );

  return {
    phase,
    view,
    error,
    checking,
    notice,
    dismissNotice: () => setNotice(null),
    retry,
    checkAgain,
    markWrong,
    showHidden,
    openFile,
    planVisit,
  };
}

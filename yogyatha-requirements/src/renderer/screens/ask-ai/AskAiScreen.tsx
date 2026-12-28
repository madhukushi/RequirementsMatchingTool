import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  maxQuestionLength,
  type AskAnswer,
  type AskFound,
  type AskSource,
  type AskSuggestion,
} from '../../../shared/ask';
import { Button } from '../../components/Button';
import { FileTag } from '../../components/FileTag';
import { PartyTag } from '../../components/PartyTag';
import { Table, type Column } from '../../components/Table';
import { ExternalLink, FileText, GitCompare, Plus, Send, TriangleAlert } from '../../components/icons';
import { recordPath } from '../../routes';
import { PageHeader } from '../../shell/PageHeader';
import { useAsk } from '../../state/ask';
import { strings } from '../../strings';
import { groupSources, placesText } from './groupSources';
import styles from './AskAi.module.css';

const t = strings.ask;

const suggestionText = (s: AskSuggestion): string =>
  s.kind === 'draftReply' ? t.suggestReply(s.name) : t.suggest[s.kind];

/** The line the app can say by itself, from what it counted. */
function summary(f: AskFound): string {
  const n = f.table?.total ?? 0;
  switch (f.kind) {
    case 'properties':
      return t.foundProperties(n);
    case 'people':
    case 'reply':
      return t.foundPeople(n);
    case 'notCalled':
      return t.notCalled(n, f.days ?? 7);
    case 'matchBuyers':
      return n ? t.foundBuyers(n) : t.noBuyers;
    case 'files':
      return t.foundInFiles;
    case 'nothing':
      return t.nothing;
  }
}

function notice(answer: AskAnswer | null): string | null {
  if (answer?.status === 'unavailable') return t.aiUnavailable;
  if (answer?.status === 'tooSlow') return t.aiTooSlow;
  if (answer?.status === 'unsupported') return t.aiUnsupported;
  return null;
}

function FoundIn({ source }: { source: AskSource }) {
  return (
    <span className={styles.foundIn}>
      {source.fileType && <FileTag type={source.fileType} />}
      {source.party && <PartyTag party={source.party} />}
      <span className="text-small">{source.kind === 'record' ? source.place : source.title}</span>
    </span>
  );
}

/** Screen 5: ask in plain words. The rows come from the records and files at once, then the AI adds a sentence. */
export function AskAiScreen({ navigate }: { navigate: (path: string) => void }) {
  const { phase, question, found, answer, error, ask, matchBuyers, reset } = useAsk();
  const [text, setText] = useState('');
  const [suggestions, setSuggestions] = useState<AskSuggestion[]>([]);
  // The message belongs to one answer, so it goes when the answer does.
  const [message, setMessage] = useState<{ for: string; text: string; bad?: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void window.api.ask.suggestions().then((res) => {
      if (active && res.ok) setSuggestions(res.data);
    });
    return () => {
      active = false;
    };
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    void ask(text);
    setText('');
  };

  const say = (line: string, bad = false) => setMessage({ for: found?.id ?? '', text: line, bad });

  const openSource = async (s: AskSource) => {
    if (s.requirementId) {
      navigate(recordPath(s.requirementId));
      return;
    }
    if (!found) return;
    const res = await window.api.ask.openSource({ answerId: found.id, sourceId: s.id });
    if (!res.ok) say(res.message, true);
  };

  const headers = found?.table ? [...found.table.columns.map((c) => t.columns[c]), t.foundIn] : [];

  const saveExcel = async () => {
    if (!found) return;
    const res = await window.api.ask.saveExcel({ answerId: found.id, headers });
    if (!res.ok) say(res.message, true);
    else if (res.data) say(t.saved(res.data.count));
  };

  const sourceOf = (id: string) => found?.sources.find((s) => s.id === id);
  const said = answer?.status === 'ok' ? answer.text : null;

  const copy = async () => {
    if (!found) return;
    const rows = found.table?.rows.map((r) => {
      const s = sourceOf(r.sourceId);
      return [...r.cells, s ? `${s.title}, ${s.place}` : ''].join('\t');
    });
    const lines = [said ?? summary(found), ...(rows ? ['', headers.join('\t'), ...rows] : [])];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      say(t.copied);
    } catch {
      say(t.copyFailed, true);
    }
  };

  const columns: Column<{ cells: string[]; sourceId: string }>[] = [
    ...(found?.table?.columns ?? []).map((key, i) => ({
      key,
      header: t.columns[key],
      render: (row: { cells: string[] }) =>
        row.cells[i] ? (
          <span className={i === 0 ? 'text-body-strong' : undefined}>{row.cells[i]}</span>
        ) : (
          <span className={styles.muted}>{key === 'lastCall' ? t.never : t.notListed}</span>
        ),
    })),
    {
      key: 'foundIn',
      header: t.foundIn,
      render: (row) => {
        const s = sourceOf(row.sourceId);
        return s ? <FoundIn source={s} /> : null;
      },
    },
  ];

  // Once the AI has named its sources, only those and the ones in the table count as used.
  const used = (found?.sources ?? []).filter(
    (s) =>
      answer?.status !== 'ok' ||
      answer.sourceIds.includes(s.id) ||
      found?.table?.rows.some((r) => r.sourceId === s.id),
  );
  const groups = groupSources(used);
  const warning = notice(answer);
  const shownMessage = message && message.for === found?.id ? message : null;

  return (
    <div className={styles.screen}>
      <PageHeader
        title={t.title}
        subtitle={t.subtitle}
        actions={
          <Button
            variant="secondary"
            icon={Plus}
            onClick={() => {
              reset();
              setText('');
              input.current?.focus();
            }}
          >
            {t.newQuestion}
          </Button>
        }
      />
      <div className={styles.content}>
        <section className={styles.chat} aria-label={t.title}>
          <div className={styles.talk}>
            {phase === 'idle' && <p className={styles.muted}>{t.empty}</p>}
            {phase !== 'idle' && <p className={styles.question}>{question}</p>}
            {phase === 'finding' && <p role="status">{t.finding}</p>}
            {phase === 'error' && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            {found && (
              <>
                {warning && (
                  <p role="status" className={styles.warning}>
                    <TriangleAlert size={16} aria-hidden="true" />
                    {warning}
                  </p>
                )}
                <p className={styles.answer} aria-live="polite">
                  {said ?? summary(found)}
                </p>
                {phase === 'thinking' && (
                  <p role="status" className={`${styles.muted} text-small`}>
                    {t.thinking}
                  </p>
                )}
                {found.table && (
                  <Table
                    columns={columns}
                    rows={found.table.rows}
                    rowKey={(r) => r.sourceId}
                    density="admin"
                    caption={t.results}
                  />
                )}
                {found.table && found.table.total > found.table.rows.length && (
                  <p className={`${styles.muted} text-small`}>
                    {t.showingSome(found.table.rows.length, found.table.total)}
                  </p>
                )}
                {!said && phase === 'done' && found.excerpts.length > 0 && (
                  <ul className={styles.excerpts} aria-label={t.excerpts}>
                    {found.excerpts.map((x) => {
                      const s = sourceOf(x.sourceId);
                      return (
                        <li key={x.sourceId}>
                          {s && <FoundIn source={s} />}
                          <span>{x.text}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {found.kind !== 'nothing' && (
                  <div className={styles.actions}>
                    {found.canMatchBuyers && (
                      <Button variant="secondary" icon={GitCompare} onClick={() => void matchBuyers()}>
                        {t.matchWithBuyers}
                      </Button>
                    )}
                    {found.table && (
                      <Button variant="secondary" icon={FileText} onClick={() => void saveExcel()}>
                        {t.saveExcel}
                      </Button>
                    )}
                    <Button variant="quiet" onClick={() => void copy()}>
                      {t.copyAnswer}
                    </Button>
                  </div>
                )}
                {shownMessage && (
                  <p
                    role={shownMessage.bad ? 'alert' : 'status'}
                    className={shownMessage.bad ? styles.error : styles.muted}
                  >
                    {shownMessage.text}
                  </p>
                )}
                <p className={styles.warning}>
                  <TriangleAlert size={16} aria-hidden="true" />
                  {[
                    t.onlyThisComputer,
                    ...found.off.map((c) => t.off(c.name, c.files)),
                    ...(found.waiting ? [t.waiting(found.waiting)] : []),
                  ].join(' ')}
                </p>
              </>
            )}
          </div>
          <div className={styles.suggestions}>
            {suggestions.map((s) => (
              <button
                key={s.kind}
                type="button"
                className={styles.suggestion}
                onClick={() => void ask(suggestionText(s))}
              >
                {suggestionText(s)}
              </button>
            ))}
          </div>
          <form className={styles.form} onSubmit={submit}>
            <input
              ref={input}
              className={`${styles.input} text-body`}
              value={text}
              maxLength={maxQuestionLength}
              placeholder={t.placeholder}
              aria-label={t.placeholder}
              onChange={(e) => setText(e.target.value)}
            />
            <Button type="submit" icon={Send} disabled={!text.trim()}>
              {t.ask}
            </Button>
          </form>
        </section>

        {found && (
          <section className={styles.panel} aria-labelledby="ask-files">
            <h2 id="ask-files" className="text-heading">
              {t.filesUsed}
            </h2>
            {groups.length === 0 && <p className={styles.muted}>{t.noFilesUsed}</p>}
            <ul className={styles.sources}>
              {groups.map(({ source, places }) => (
                <li key={source.id}>
                  <div className={styles.sourceHead}>
                    {source.fileType && <FileTag type={source.fileType} />}
                    {source.party && <PartyTag party={source.party} />}
                    <span className={`${styles.sourceName} text-body-strong`}>{source.title}</span>
                    <button
                      type="button"
                      className={styles.open}
                      aria-label={t.open(source.title)}
                      onClick={() => void openSource(source)}
                    >
                      <ExternalLink size={16} aria-hidden="true" />
                    </button>
                  </div>
                  <span className={`${styles.muted} text-small`}>
                    {source.computerName
                      ? t.placeOn(placesText(places), source.computerName)
                      : placesText(places)}
                  </span>
                </li>
              ))}
            </ul>
            <div className={styles.checked}>
              <span className="text-body-strong">{t.filesChecked(found.checked.files)}</span>
              <span className={`${styles.muted} text-small`}>
                {found.checked.files
                  ? t.checkedOn(t.list(found.checked.fileTypes.map((x) => t.fileTypes[x])))
                  : t.noFolders}
              </span>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

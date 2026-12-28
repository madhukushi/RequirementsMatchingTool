import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { propertyKind, type LabelOf } from '../../../shared/summary';
import { isClosedStage } from '../../../shared/waitingOn';
import type { Requirement } from '../../../shared/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { PartyTag } from '../../components/PartyTag';
import { SelectField } from '../../components/SelectField';
import { Check, Clock } from '../../components/icons';
import { recordPath } from '../../routes';
import { PageHeader } from '../../shell/PageHeader';
import { strings } from '../../strings';
import { counted, timeRanges, useWorkflow, type Column, type ColumnStage } from './useWorkflow';
import styles from './Workflow.module.css';

const t = strings.workflow;

/** The cards in a column stop here, so "any time" on a big database does not draw thousands of cards. */
export const columnLimit = 100;

/** "Villa, Injambakkam": the kind of property and the area (without ", Chennai"). */
function cardLine(r: Requirement, labelOf: LabelOf): string {
  const area = r.locationText.split(',')[0]?.trim() ?? '';
  const kind = propertyKind(r, labelOf) || (typeof r.data['details'] === 'string' ? r.data['details'] : '');
  return [kind, area].filter(Boolean).join(', ');
}

interface CardViewProps {
  card: Requirement;
  closed: boolean;
  line: string;
  handler: string;
}

/** What a card shows. The same drawing is used on the board and under the pointer while dragging. */
function CardView({ card, closed, line, handler }: CardViewProps) {
  return (
    <>
      <PartyTag party={card.party} />
      <span className={`${styles.cardName} text-body-strong`}>{card.name}</span>
      {line && <span className={`${styles.line} text-small`}>{line}</span>}
      {closed && card.waitingOn === 'none' ? (
        <span className={`${styles.waitingLine} ${styles.sale} text-small-strong`}>
          <Check size={16} aria-hidden="true" />
          {t.saleRegistered}
        </span>
      ) : (
        card.waitingOn !== 'none' && (
          <span
            className={`${styles.waitingLine} ${card.waitingOn === 'md' ? styles.waitingMd : ''} text-small-strong`}
          >
            <Clock size={16} aria-hidden="true" />
            {t.waiting[card.waitingOn]}
          </span>
        )
      )}
      {handler && <span className={`${styles.line} text-small`}>{handler}</span>}
    </>
  );
}

interface CardProps extends CardViewProps {
  stage: ColumnStage;
  onOpen: () => void;
  onStep: (step: -1 | 1) => void;
}

function Card({ card, stage, onOpen, onStep, ...view }: CardProps) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: card.id });
  function onKeyDown(e: KeyboardEvent) {
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      onStep(e.key === 'ArrowLeft' ? -1 : 1);
    }
  }
  return (
    <button
      type="button"
      ref={setNodeRef}
      data-card={card.id}
      className={`${styles.card} ${isDragging ? styles.dragging : ''}`}
      aria-label={t.openCard(card.name, stage.label)}
      onClick={onOpen}
      onKeyDown={onKeyDown}
      {...attributes}
      {...listeners}
      aria-describedby="workflow-move-hint"
    >
      <CardView card={card} {...view} />
    </button>
  );
}

function ColumnView({ column, children }: { column: Column; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.stage.value });
  const n = column.cards.length;
  return (
    <section
      ref={setNodeRef}
      className={`${styles.column} ${isOver ? styles.columnOver : ''}`}
      aria-label={t.columnCount(column.stage.label, n)}
    >
      <div className={styles.columnHead}>
        <h2 className="text-body-strong">{column.stage.label}</h2>
        <span className={`${styles.columnCount} text-small`} aria-hidden="true">
          {n}
        </span>
      </div>
      <div className={styles.cards}>{children}</div>
    </section>
  );
}

interface WorkflowScreenProps {
  navigate: (path: string) => void;
}

/** Screen 3: five stage columns, three counters, drag a card to change its stage. Moving to Closed asks first. */
export function WorkflowScreen({ navigate }: WorkflowScreenProps) {
  const w = useWorkflow();
  // A small distance before a drag starts, so a click on a card still opens the requirement.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const [dragging, setDragging] = useState<string | null>(null);
  const [closing, setClosing] = useState<{ card: Requirement; stage: ColumnStage } | null>(null);
  const [busy, setBusy] = useState(false);
  const refocus = useRef<string | null>(null);

  const stageOf = new Map(w.columns.map((c) => [c.stage.value, c.stage]));
  const cardOf = new Map(w.columns.flatMap((c) => c.cards.map((r) => [r.id, r] as const)));

  // A moved card is drawn again in its new column, which drops focus. Give it back to the card that was moved by key.
  useLayoutEffect(() => {
    if (!refocus.current) return;
    const id = refocus.current;
    refocus.current = null;
    document.querySelector<HTMLElement>(`[data-card="${id}"]`)?.focus();
  });

  async function moveTo(card: Requirement, stage: ColumnStage, byKey: boolean) {
    if (card.stage === stage.value) return;
    // Moving to Closed asks first. Nothing is saved until it is confirmed.
    if (isClosedStage(stage)) {
      setClosing({ card, stage });
      return;
    }
    await save(card, stage, byKey);
  }

  async function save(card: Requirement, stage: ColumnStage, byKey: boolean) {
    if (byKey) refocus.current = card.id;
    await w.move(card, stage, {
      failed: t.moveFailed,
      changed: t.changedByOther,
      moved: t.moved(card.name, stage.label),
    });
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const card = cardOf.get(String(e.active.id));
    const stage = e.over ? stageOf.get(String(e.over.id)) : undefined;
    if (card && stage) void moveTo(card, stage, false);
  }

  function step(card: Requirement, by: -1 | 1) {
    const at = w.columns.findIndex((c) => c.stage.value === card.stage);
    const target = w.columns[at + by];
    if (target) void moveTo(card, target.stage, true);
  }

  async function confirmClose() {
    if (!closing) return;
    setBusy(true);
    await save(closing.card, closing.stage, false);
    setBusy(false);
    setClosing(null);
  }

  const dragged = dragging ? cardOf.get(dragging) : undefined;
  const viewOf = (card: Requirement): CardViewProps => ({
    card,
    closed: isClosedStage(stageOf.get(card.stage)),
    line: cardLine(card, w.labelOf),
    handler: w.userName.get(card.handledBy) ?? '',
  });

  return (
    <div className={styles.screen}>
      <PageHeader
        title={strings.pages.workflow.title}
        subtitle={t.subtitle}
        actions={
          <>
            <span className={`${styles.show} text-small`}>{t.show}</span>
            <div className={styles.range}>
              <SelectField
                label={t.timeRangeLabel}
                icon={Clock}
                value={w.range}
                options={timeRanges.map((r) => ({ value: r, label: t.ranges[r] }))}
                onChange={(e) => w.setRange(e.target.value as (typeof timeRanges)[number])}
              />
            </div>
            <div className={styles.team}>
              <SelectField
                label={t.teamLabel}
                value={w.handledBy}
                options={[
                  { value: '', label: t.wholeTeam },
                  ...w.users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name })),
                ]}
                onChange={(e) => w.setHandledBy(e.target.value)}
              />
            </div>
          </>
        }
      />

      <div className={styles.content}>
        <ul className={styles.counters} aria-label={t.counterGroup}>
          {counted.map((key) => (
            <li key={key} className={styles.counter}>
              <span className={styles.count}>{w.counts[key]}</span>
              <span className={styles.counterText}>
                <span className="text-body-strong">{t.counters[key].title}</span>
                <span className={`${styles.hint} text-small`}>{t.counters[key].hint}</span>
              </span>
            </li>
          ))}
        </ul>

        {w.message && (
          <p role="alert" className={`${styles.notice} text-small-strong`}>
            {w.message}
          </p>
        )}
        <p role="status" className="visually-hidden">
          {w.announce}
        </p>
        <p id="workflow-move-hint" className="visually-hidden">
          {t.moveHint}
        </p>

        {w.phase === 'loading' && (
          <p role="status" className={styles.message}>
            {t.loading}
          </p>
        )}
        {w.phase === 'error' && (
          <div role="alert" className={styles.emptyBox}>
            <p className="text-heading">{t.loadFailed}</p>
            {w.error && <p>{w.error}</p>}
            <Button onClick={w.retry}>{t.tryAgain}</Button>
          </div>
        )}
        {w.phase === 'ready' && w.total === 0 && (
          <div className={styles.emptyBox}>
            <p className="text-heading">{t.emptyTitle}</p>
            <p>{t.emptyBody}</p>
          </div>
        )}
        {w.phase === 'ready' && w.total > 0 && (
          <DndContext
            sensors={sensors}
            onDragStart={(e: DragStartEvent) => setDragging(String(e.active.id))}
            onDragCancel={() => setDragging(null)}
            onDragEnd={onDragEnd}
          >
            <div className={styles.board}>
              {w.columns.map((column) => (
                <ColumnView key={column.stage.value} column={column}>
                  {column.cards.slice(0, columnLimit).map((card) => (
                    <Card
                      key={card.id}
                      {...viewOf(card)}
                      stage={column.stage}
                      onOpen={() => navigate(recordPath(card.id))}
                      onStep={(by) => step(card, by)}
                    />
                  ))}
                  {column.cards.length > columnLimit && (
                    <p className={`${styles.more} text-small`}>
                      {t.moreInColumn(columnLimit, column.cards.length)}
                    </p>
                  )}
                </ColumnView>
              ))}
            </div>
            <DragOverlay dropAnimation={null}>
              {dragged ? (
                <div className={`${styles.card} ${styles.overlay}`}>
                  <CardView {...viewOf(dragged)} />
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        )}
      </div>

      <Dialog
        open={closing !== null}
        title={closing ? t.closeTitle(closing.card.name) : ''}
        onClose={() => setClosing(null)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setClosing(null)}>
              {t.closeKeep}
            </Button>
            <Button disabled={busy} onClick={() => void confirmClose()}>
              {t.closeConfirm}
            </Button>
          </>
        }
      >
        <p>{t.closeBody}</p>
      </Dialog>
    </div>
  );
}

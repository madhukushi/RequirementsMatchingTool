import { useState } from 'react';
import type { MatchCard, NeedLine } from '../../../shared/matches';
import type { NeedResult } from '../../../shared/matchRules';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { FileTag } from '../../components/FileTag';
import { PartyTag } from '../../components/PartyTag';
import {
  Building2,
  Check,
  ExternalLink,
  FileText,
  Minus,
  Pencil,
  RefreshCw,
  TriangleAlert,
  Users,
  X,
} from '../../components/icons';
import { recordPath } from '../../routes';
import { PageHeader } from '../../shell/PageHeader';
import { strings } from '../../strings';
import { shortDate, shortTime } from '../requirement/formatting';
import { ChooseRequirement } from './ChooseRequirement';
import { useMatches } from './useMatches';
import styles from './Matches.module.css';

const t = strings.matches;

interface MatchesScreenProps {
  /** The requirement to show matches for. Leave out to choose one. */
  requirementId?: string;
  navigate: (path: string) => void;
}

/** "today at 10:42 AM", or "18 Dec at 10:42 AM" for an earlier day. */
function when(iso: string): string {
  const at = new Date(iso);
  const now = new Date();
  const sameDay =
    at.getFullYear() === now.getFullYear() &&
    at.getMonth() === now.getMonth() &&
    at.getDate() === now.getDate();
  return sameDay ? t.today(shortTime(iso)) : t.onDay(shortDate(iso), shortTime(iso));
}

const markIcon = { met: Check, near: TriangleAlert, missed: X, unknown: Minus } as const;
const markClass = {
  met: styles.met,
  near: styles.near,
  missed: styles.missed,
  unknown: styles.unknown,
} as const;

function Need({ need }: { need: NeedResult }) {
  const Icon = markIcon[need.status];
  return (
    <li className={`${styles.need} text-body`}>
      <Icon size={16} aria-hidden="true" className={markClass[need.status]} />
      <span className="visually-hidden">{t.marks[need.status]}: </span>
      {need.text}
    </li>
  );
}

interface CardProps {
  card: MatchCard;
  primary: boolean;
  onOpenFile: () => void;
  onOpenRequirement: () => void;
  onPlan: () => void;
  onWrong: () => void;
}

function MatchCardView({ card, primary, onOpenFile, onOpenRequirement, onPlan, onWrong }: CardProps) {
  const isProperty = card.kind === 'property';
  const Picture = isProperty ? Building2 : Users;
  return (
    <li className={styles.card}>
      {/* The design shows a photo of the property. No pictures are read from the files yet, so a plain tile stands in. */}
      <div className={styles.picture} role="img" aria-label={t.pictureLabel}>
        <Picture size={40} aria-hidden="true" />
      </div>
      <div className={styles.cardBody}>
        <div className={styles.cardHead}>
          <h2 className="text-heading">{card.title}</h2>
          <span className={`${styles.fits} text-body-strong`}>{t.fitsLabel(card.met, card.total)}</span>
        </div>
        <p className={`${styles.line} text-body`}>{card.line}</p>
        <ul className={styles.needs}>
          {card.needs.map((need) => (
            <Need key={need.key} need={need} />
          ))}
        </ul>
        <div className={styles.cardFoot}>
          <div className={styles.source}>
            {card.source ? (
              <>
                <FileTag type={card.source.fileType} />
                <span className="text-small">
                  {card.source.fileName}, {card.source.locator}, {card.source.computerName}
                </span>
              </>
            ) : (
              card.party && <PartyTag party={card.party} />
            )}
          </div>
          <div className={styles.actions}>
            <Button variant="quiet" onClick={onWrong}>
              {t.wrongMatch}
            </Button>
            {isProperty ? (
              <Button variant="quiet" icon={ExternalLink} onClick={onOpenFile}>
                {t.openFile}
              </Button>
            ) : (
              <Button variant="quiet" icon={FileText} onClick={onOpenRequirement}>
                {t.openRequirement}
              </Button>
            )}
            <Button variant={primary ? 'primary' : 'secondary'} onClick={onPlan}>
              {t.planVisit}
            </Button>
          </div>
        </div>
      </div>
    </li>
  );
}

function NeedsPanel({
  title,
  party,
  lines,
  onEdit,
}: {
  title: string;
  party: 'buyer' | 'seller' | 'builder';
  lines: NeedLine[];
  onEdit: () => void;
}) {
  return (
    <section className={styles.needsPanel} aria-label={title}>
      <div className={styles.panelHead}>
        <h2 className="text-heading">{title}</h2>
        <PartyTag party={party} />
      </div>
      <dl className={styles.lines}>
        {lines.map((l) => (
          <div key={l.key} className={styles.lineRow}>
            <dt className={`${styles.lineLabel} text-small`}>{t.lineLabels[l.key]}</dt>
            <dd className="text-body">{l.value}</dd>
          </div>
        ))}
      </dl>
      <Button variant="secondary" icon={Pencil} className={styles.edit} onClick={onEdit}>
        {t.editRequirement}
      </Button>
    </section>
  );
}

/** Screen 4: the properties that fit a buyer, or the buyers that fit a seller's or builder's property. */
export function MatchesScreen({ requirementId, navigate }: MatchesScreenProps) {
  if (!requirementId) return <ChooseRequirement navigate={navigate} />;
  return <RecordMatches key={requirementId} requirementId={requirementId} navigate={navigate} />;
}

function RecordMatches({
  requirementId,
  navigate,
}: {
  requirementId: string;
  navigate: (p: string) => void;
}) {
  const m = useMatches(requirementId);
  const [planning, setPlanning] = useState<MatchCard | null>(null);

  if (m.phase === 'loading') {
    return (
      <div className={styles.center} role="status">
        {t.loading}
      </div>
    );
  }
  if (m.phase === 'notFound') {
    return (
      <div className={styles.center} role="alert">
        <h1 className="text-title">{t.notFoundTitle}</h1>
        <p>{t.notFoundBody}</p>
        <Button onClick={() => navigate('/matches')}>{t.chooseAnother}</Button>
      </div>
    );
  }
  if (m.phase === 'error' || !m.view) {
    return (
      <div className={styles.center} role="alert">
        <h1 className="text-title">{t.loadFailed}</h1>
        <p>{m.error}</p>
        <Button onClick={m.retry}>{t.tryAgain}</Button>
      </div>
    );
  }

  const v = m.view;
  const owner = v.party !== 'buyer';
  const firstFull = v.cards.findIndex((c) => c.met === c.total);
  const planName = planning ? (owner ? planning.title : v.name) : '';
  const empty =
    v.checked === 0
      ? { title: owner ? t.noBuyersTitle : t.noFilesTitle, body: owner ? t.noBuyersBody : t.noFilesBody }
      : { title: t.emptyTitle, body: t.emptyBody };

  const confirmPlan = async () => {
    if (!planning) return;
    const card = planning;
    setPlanning(null);
    await m.planVisit(card.targetId, t.visitPlanned(owner ? card.title : v.name));
  };

  return (
    <div className={styles.screen}>
      <PageHeader
        title={t.title(v.name)}
        subtitle={(owner ? t.subtitleOwner : t.subtitleBuyer)(when(v.checkedAt))}
        actions={
          <Button
            variant="secondary"
            icon={RefreshCw}
            disabled={m.checking}
            onClick={() => void m.checkAgain()}
          >
            {m.checking ? t.checking : t.checkAgain}
          </Button>
        }
      />
      <div className={styles.content}>
        <NeedsPanel
          title={owner ? t.offersTitle : t.needsTitle}
          party={v.party}
          lines={v.needLines}
          onEdit={() => navigate(recordPath(v.requirementId))}
        />
        <div className={styles.results}>
          {m.notice && (
            <p
              role={m.notice.kind === 'error' ? 'alert' : 'status'}
              className={`${styles.notice} ${m.notice.kind === 'error' ? styles.noticeError : ''} text-small-strong`}
            >
              {m.notice.text}
              {m.notice.undo && (
                <Button
                  variant="quiet"
                  onClick={() => m.notice?.undo && void m.markWrong(m.notice.undo, false, '')}
                >
                  {t.undo}
                </Button>
              )}
            </p>
          )}
          {v.cards.length === 0 ? (
            <div className={styles.empty}>
              <h2 className="text-heading">{empty.title}</h2>
              <p>{empty.body}</p>
            </div>
          ) : (
            <ul className={styles.list}>
              {v.cards.map((card, i) => (
                <MatchCardView
                  key={card.targetId}
                  card={card}
                  primary={i === firstFull}
                  onOpenFile={() => void m.openFile(card.targetId)}
                  onOpenRequirement={() => navigate(recordPath(card.targetId))}
                  onPlan={() => setPlanning(card)}
                  onWrong={() => void m.markWrong(card, true, t.markedWrong(card.title))}
                />
              ))}
            </ul>
          )}
          {v.hidden > 0 && (
            <p className={`${styles.footer} text-small`}>
              {t.hidden(v.hidden)}{' '}
              <Button variant="quiet" onClick={() => void m.showHidden()}>
                {t.showHidden}
              </Button>
            </p>
          )}
          <p className={`${styles.footer} text-small`}>{owner ? t.footerOwner : t.footerBuyer}</p>
        </div>
      </div>

      <Dialog
        open={planning !== null}
        title={t.visitTitle(planName)}
        onClose={() => setPlanning(null)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setPlanning(null)}>
              {strings.common.cancel}
            </Button>
            <Button onClick={() => void confirmPlan()}>{t.visitConfirm}</Button>
          </>
        }
      >
        {t.visitBody}
      </Dialog>
    </div>
  );
}

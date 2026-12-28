import { useEffect, useState } from 'react';
import { isProvisionalNumber } from '../../../shared/recordNumber';
import type { Party, WaitingOn } from '../../../shared/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { PartyTag } from '../../components/PartyTag';
import { SelectField } from '../../components/SelectField';
import { Check, Trash2 } from '../../components/icons';
import { FormRenderer } from '../../forms/FormRenderer';
import { PageHeader } from '../../shell/PageHeader';
import type { SessionUser } from '../../state/session';
import { strings } from '../../strings';
import { DeleteRequirementDialog } from '../requirements/DeleteRequirementDialog';
import { CallNotesPanel } from './CallNotesPanel';
import { MatchesStrip } from './MatchesStrip';
import { PhotosPanel } from './PhotosPanel';
import { usePhotos } from './usePhotos';
import { recordPath } from '../../routes';
import { shortDate } from './formatting';
import { useRequirementForm } from './useRequirementForm';
import styles from './RequirementScreen.module.css';

interface RequirementScreenProps {
  /** The record to open. Leave out for a new requirement. */
  id?: string;
  me: SessionUser;
  navigate: (path: string, options?: { replace?: boolean }) => void;
}

const waitingOptions = (['team', 'customer', 'md', 'none'] as const).map((w) => ({
  value: w,
  label: strings.requirement.waitingOptions[w],
}));

/** Screens 1A, 1B, 1C and 7: one requirement as a form, with call notes and the matches strip. */
export function RequirementScreen({ id, me, navigate }: RequirementScreenProps) {
  const f = useRequirementForm({ routeId: id, me, navigate });
  const [deleting, setDeleting] = useState(false);
  const photos = usePhotos({
    ...(f.record ? { requirementId: f.record.id } : {}),
    pending: f.pendingPhotos,
    setPending: f.setPendingPhotos,
  });

  // Ctrl+S runs Save, as in the kit's rules. It waits while a dialog is open or a save is running.
  const { saveDraft, busy, phase } = f;
  useEffect(() => {
    if (phase !== 'ready') return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (!e.repeat && !busy && !document.querySelector('dialog[open]')) void saveDraft();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, busy, saveDraft]);

  if (f.phase === 'loading') {
    return (
      <div className={styles.center} role="status">
        {strings.requirement.loading}
      </div>
    );
  }
  if (f.phase === 'notFound' || f.phase === 'error') {
    const notFound = f.phase === 'notFound';
    return (
      <div className={styles.center} role="alert">
        <h1 className="text-title">
          {notFound ? strings.requirement.notFoundTitle : strings.requirement.loadFailed}
        </h1>
        <p>{notFound ? strings.requirement.notFoundBody : f.loadError}</p>
        {notFound ? (
          <Button onClick={() => navigate('/requirements')}>{strings.requirement.back}</Button>
        ) : (
          <Button onClick={f.retry}>{strings.requirement.tryAgain}</Button>
        )}
      </div>
    );
  }
  if (!f.form) return null;

  const record = f.record;
  const title = record?.name || strings.requirement.newTitle;
  const subtitle = record
    ? isProvisionalNumber(record.number)
      ? strings.requirement.subtitleProvisional(
          shortDate(record.createdAt),
          f.userName(record.createdBy ?? ''),
        )
      : strings.requirement.subtitle(
          record.number,
          shortDate(record.createdAt),
          f.userName(record.createdBy ?? ''),
        )
    : strings.requirement.notSaved;

  const stageOptions = f.stages
    .filter((s) => (s.status === 'active' && !s.deletedAt) || s.value === f.header.stage)
    .map((s) => ({ value: s.value, label: s.label }));
  const userOptions = f.users
    .filter((u) => u.active || u.id === f.header.handledBy)
    .map((u) => ({ value: u.id, label: u.name }));

  return (
    <div className={styles.screen}>
      <PageHeader
        title={title}
        subtitle={subtitle}
        badges={
          <>
            {record && <PartyTag party={record.party} />}
            {f.hasDraft && (
              <span className={`${styles.draft} text-small-strong`}>{strings.requirement.draftBadge}</span>
            )}
          </>
        }
        actions={
          <div className={styles.headerSelects}>
            <HeaderSelect
              label={strings.requirement.stage}
              value={f.header.stage}
              options={stageOptions}
              onChange={f.setStage}
            />
            <HeaderSelect
              label={strings.requirement.handledBy}
              value={f.header.handledBy}
              options={userOptions}
              onChange={f.setHandledBy}
            />
            {/* The Waiting on choice has no Figma design. It uses the same select as Stage and Handled by. */}
            <HeaderSelect
              label={strings.requirement.waitingOn}
              value={f.header.waitingOn}
              options={waitingOptions}
              onChange={(v) => f.setWaitingOn(v as WaitingOn)}
            />
            {/* The follow-up date has no Figma design. It sits with the other header choices. */}
            <label className={styles.headerSelect}>
              <span className="text-small">{strings.requirement.followUp}</span>
              <Field
                type="date"
                label={strings.requirement.followUp}
                value={f.header.followUpOn}
                onChange={(e) => f.setFollowUpOn(e.target.value)}
              />
            </label>
          </div>
        }
      />

      <div className={styles.content}>
        <section className={styles.formCard} aria-label={title}>
          {f.draftStale && (
            <p className={`${styles.stale} text-small`} role="status">
              {strings.requirement.draftStale}
            </p>
          )}
          {f.duplicates.map((d) => (
            <p key={d.id} className={`${styles.stale} text-small`} role="status">
              {strings.requirement.duplicateNumber(d.name, d.number)}{' '}
              <button type="button" className={styles.linkButton} onClick={() => navigate(recordPath(d.id))}>
                {strings.requirement.openDuplicate(d.number)}
              </button>
            </p>
          ))}
          <FormRenderer
            form={f.form}
            party={f.party}
            onPartyChange={(p: Party) => void f.changeParty(p)}
            state={f.state}
            errors={f.errors}
            options={f.options}
            onChange={f.setField}
            onBlur={f.blurField}
            autoFocusKey={f.isNew ? 'location' : undefined}
            photos={<PhotosPanel photos={photos} name={title} />}
            files={{
              choose: () => window.api.attachments.choose(),
              open: (fileId) => window.api.attachments.open({ fileId, ...(id ? { requirementId: id } : {}) }),
            }}
          />
        </section>

        <div className={styles.side}>
          <CallNotesPanel
            notes={f.notes}
            defaultCallWith={f.party}
            loadError={f.notesError}
            pending={f.notesPending}
            onAdd={f.addNote}
            onEdit={f.editNote}
            onDelete={f.deleteNote}
          />
          <MatchesStrip record={f.record} navigate={navigate} />
        </div>
      </div>

      <div className={styles.saveBar}>
        {record && (
          <Button variant="quiet" icon={Trash2} disabled={f.busy} onClick={() => setDeleting(true)}>
            {strings.requirement.deleteButton}
          </Button>
        )}
        <span
          className={`${styles.notice} ${f.notice?.kind === 'error' ? styles.error : styles.ok} text-small-strong`}
          role={f.notice?.kind === 'error' ? 'alert' : 'status'}
        >
          {f.notice?.text}
        </span>
        <span className={`${styles.help} text-small`}>{strings.requirement.saveHelp}</span>
        <Button
          variant="secondary"
          disabled={f.busy}
          aria-keyshortcuts="Control+S"
          onClick={() => void f.saveDraft()}
        >
          {strings.requirement.save}
        </Button>
        <Button icon={Check} disabled={f.busy} onClick={() => void f.saveChanges()}>
          {strings.requirement.saveChanges}
        </Button>
      </div>

      {/* No Figma design for this warning. Built from the Dialog component. */}
      <Dialog
        open={f.staleOpen}
        title={strings.requirement.staleTitle}
        onClose={() => f.setStaleOpen(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => f.setStaleOpen(false)}>
              {strings.common.cancel}
            </Button>
            <Button
              onClick={() => {
                f.setStaleOpen(false);
                void f.saveChanges(true);
              }}
            >
              {strings.requirement.staleKeep}
            </Button>
          </>
        }
      >
        {strings.requirement.staleBody}
      </Dialog>

      <DeleteRequirementDialog
        target={deleting && record ? { id: record.id, name: record.name } : null}
        onClose={() => setDeleting(false)}
        onDeleted={() => navigate('/requirements')}
      />
    </div>
  );
}

function HeaderSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <label className={styles.headerSelect}>
      <span className="text-small">{label}</span>
      <SelectField label={label} value={value} options={options} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

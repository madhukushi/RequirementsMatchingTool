import { useMemo, useState } from 'react';
import type { Party } from '../../../shared/types';
import { Button } from '../../components/Button';
import { Tabs } from '../../components/Tabs';
import { Check, Clock, Eye } from '../../components/icons';
import { PageHeader } from '../../shell/PageHeader';
import { strings } from '../../strings';
import { working } from './adminEdits';
import { DropdownListsTab } from './DropdownListsTab';
import { FormFieldsTab } from './FormFieldsTab';
import { PreviewDialog } from './PreviewDialog';
import { useAdminForms } from './useAdminForms';
import styles from './FormSettingsScreen.module.css';

const t = strings.admin;
const tabs = [
  { id: 'fields', label: t.tabFields },
  { id: 'lists', label: t.tabLists },
] as const;

/** Screens 11, 12 and 13: what each form asks for, and the lists behind the dropdowns. Admin only. */
export function FormSettingsScreen() {
  const admin = useAdminForms();
  const { phase, forms, notice, busy } = admin;
  const [tab, setTab] = useState<'fields' | 'lists'>('fields');
  const [party, setParty] = useState<Party>('buyer');
  const [previewing, setPreviewing] = useState(false);

  const changes = forms?.changes ?? 0;
  const formsWithChanges = forms ? Object.values(forms.forms).filter((f) => f.changes > 0).length : 0;
  const previewDef = useMemo(() => (forms ? working(forms, party) : null), [forms, party]);

  return (
    <div className={styles.screen}>
      <PageHeader
        title={t.title}
        subtitle={t.subtitle}
        actions={
          <>
            {changes > 0 && (
              <span className={`${styles.unpublished} text-small-strong`} role="status">
                <Clock size={16} aria-hidden="true" />
                {t.unpublished(changes)}
              </span>
            )}
            <Button variant="secondary" icon={Eye} disabled={!previewDef} onClick={() => setPreviewing(true)}>
              {t.preview}
            </Button>
            <Button
              icon={Check}
              disabled={changes === 0 || busy}
              onClick={() => void admin.publish(formsWithChanges)}
            >
              {t.publish}
            </Button>
          </>
        }
        footer={
          <Tabs
            tabs={tabs}
            value={tab}
            onChange={(id) => setTab(id as 'fields' | 'lists')}
            label={t.tabsLabel}
          />
        }
      />

      <div className={styles.content}>
        {notice && (
          <p
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={`${styles.notice} ${notice.kind === 'error' ? styles.noticeError : ''} text-small-strong`}
          >
            {notice.text}
          </p>
        )}
        {phase === 'loading' && <p className={styles.message}>{t.loading}</p>}
        {phase === 'error' && (
          <p role="alert" className={styles.message}>
            {t.loadFailed}
          </p>
        )}
        {phase === 'ready' && tab === 'fields' && (
          <FormFieldsTab admin={admin} party={party} onParty={setParty} />
        )}
        {phase === 'ready' && tab === 'lists' && <DropdownListsTab admin={admin} />}
      </div>

      {previewing && previewDef && forms && (
        <PreviewDialog
          party={party}
          def={previewDef}
          draft={forms.forms[party].changes > 0}
          onClose={() => setPreviewing(false)}
        />
      )}
    </div>
  );
}

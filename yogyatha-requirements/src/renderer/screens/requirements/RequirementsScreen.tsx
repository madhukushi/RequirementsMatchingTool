import { useCallback, useMemo, useState } from 'react';
import type { ImportFileInfo } from '../../../shared/ipc';
import { requirementSummary } from '../../../shared/summary';
import type { Requirement } from '../../../shared/types';
import { formatMobile } from '../../../shared/validation';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { PartyTag } from '../../components/PartyTag';
import { SelectField } from '../../components/SelectField';
import { Table, type Column } from '../../components/Table';
import { Eye, FolderOpen, Pencil, Search, Trash2 } from '../../components/icons';
import { useSyncStatus } from '../../hooks/useSyncStatus';
import { newPath, recordPath } from '../../routes';
import { PageHeader } from '../../shell/PageHeader';
import type { SessionUser } from '../../state/session';
import { strings } from '../../strings';
import { DeleteRequirementDialog, type DeleteTarget } from './DeleteRequirementDialog';
import { DeletedDialog } from './DeletedDialog';
import { ImportDialog } from './ImportDialog';
import { PartyFilter } from './PartyFilter';
import { hasFilters, useRequirementList } from './useRequirementList';
import styles from './RequirementsScreen.module.css';

/** The list shows the area on its own ("Velachery"). The form and the search keep the full text ("Velachery, Chennai"). */
const areaName = (text: string) => text.split(',')[0]?.trim() ?? text;

interface RequirementsScreenProps {
  me: SessionUser;
  navigate: (path: string) => void;
}

/** Screen 2 (and 8, the delete dialog): every requirement, with filters, search, selection and virtual scrolling. */
export function RequirementsScreen({ me, navigate }: RequirementsScreenProps) {
  const isAdmin = me.role === 'admin';
  const list = useRequirementList(isAdmin);
  const sync = useSyncStatus();
  const [selected, setSelected] = useState('');
  const [lastVisible, setLastVisible] = useState(-1);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [importFile, setImportFile] = useState<ImportFileInfo | null>(null);
  const [notice, setNotice] = useState('');

  const { filters, labelOf, stageLabel, userName } = list;
  const filtered = hasFilters(filters);

  const open = useCallback((id: string) => navigate(recordPath(id)), [navigate]);

  const columns = useMemo<readonly Column<Requirement>[]>(
    () => [
      {
        key: 'name',
        header: strings.list.columns.name,
        className: styles.colName,
        render: (r) => (
          <div className={styles.nameCell}>
            <span className={`${styles.name} text-body-strong`}>{r.name}</span>
            <span className={`${styles.number} text-small`}>{r.number}</span>
          </div>
        ),
      },
      {
        key: 'party',
        header: strings.list.columns.party,
        className: styles.colParty,
        render: (r) => <PartyTag party={r.party} />,
      },
      {
        key: 'requirement',
        header: strings.list.columns.requirement,
        className: styles.colRequirement,
        render: (r) => <span className={styles.clamp}>{requirementSummary(r, labelOf)}</span>,
      },
      {
        key: 'location',
        header: strings.list.columns.location,
        className: styles.colLocation,
        render: (r) => (
          <span className={styles.clamp} title={r.locationText}>
            {areaName(r.locationText)}
          </span>
        ),
      },
      {
        key: 'contact',
        header: strings.list.columns.contact,
        className: styles.colContact,
        render: (r) => formatMobile(r.contact),
      },
      {
        key: 'stage',
        header: strings.list.columns.stage,
        className: styles.colStage,
        render: (r) => stageLabel.get(r.stage) ?? r.stage,
      },
      {
        key: 'handledBy',
        header: strings.list.columns.handledBy,
        className: styles.colHandled,
        render: (r) => userName.get(r.handledBy) ?? '',
      },
      {
        key: 'actions',
        header: strings.list.columns.actions,
        className: styles.colActions,
        hideHeader: true,
        render: (r) => (
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={strings.list.view(r.name)}
              onClick={(e) => {
                e.stopPropagation();
                open(r.id);
              }}
            >
              <Eye size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={strings.list.edit(r.name)}
              onClick={(e) => {
                e.stopPropagation();
                open(r.id);
              }}
            >
              <Pencil size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`${styles.iconButton} ${styles.danger}`}
              aria-label={strings.list.remove(r.name)}
              onClick={(e) => {
                e.stopPropagation();
                setSelected(r.id);
                setDeleting({ id: r.id, name: r.name });
              }}
            >
              <Trash2 size={18} aria-hidden="true" />
            </button>
          </div>
        ),
      },
    ],
    [labelOf, stageLabel, userName, open],
  );

  async function chooseImport() {
    setNotice('');
    const res = await window.api.excel.chooseImport();
    if (!res.ok) setNotice(res.message || strings.import.fileFailed);
    else if (res.data) setImportFile(res.data);
  }

  async function exportList() {
    setNotice('');
    const query = {
      ...(filters.party !== 'all' ? { party: filters.party } : {}),
      ...(filters.propertyType ? { propertyType: filters.propertyType } : {}),
      ...(filters.locationId ? { locationId: filters.locationId } : {}),
      ...(filters.stage ? { stage: filters.stage } : {}),
      ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
    };
    const res = await window.api.excel.exportList(query);
    if (!res.ok) setNotice(strings.list.exportFailed);
    else if (res.data) setNotice(strings.list.exported(res.data.count));
  }

  const offline = sync.kind === 'offline';
  const subtitle =
    list.phase === 'ready' &&
    (offline ? strings.list.subtitleOffline(list.total) : strings.list.subtitle(list.total));

  const showing = Math.min(Math.max(lastVisible + 1, 0), list.rows.length);
  const footer =
    strings.list.footer(showing, list.rows.length) +
    (showing < list.rows.length ? strings.list.scrollForMore : '');

  const empty =
    list.total === 0 && !filtered ? (
      <div className={styles.emptyBox}>
        <p className="text-heading">{strings.list.emptyTitle}</p>
        <p>{strings.list.emptyBody}</p>
        <Button onClick={() => navigate(newPath)}>{strings.list.emptyAction}</Button>
      </div>
    ) : (
      <div className={styles.emptyBox}>
        <p className="text-heading">{strings.list.noMatchTitle}</p>
        <p>{strings.list.noMatchBody}</p>
        <Button variant="secondary" onClick={list.clear}>
          {strings.list.clearFilters}
        </Button>
      </div>
    );

  return (
    <div className={styles.screen}>
      <PageHeader
        title={strings.pages.requirements.title}
        subtitle={subtitle || undefined}
        actions={
          <>
            {isAdmin && (
              <Button variant="secondary" onClick={() => setShowDeleted(true)}>
                {strings.list.deletedButton(list.deletedCount)}
              </Button>
            )}
            <Button variant="secondary" onClick={() => void exportList()}>
              {strings.list.exportExcel}
            </Button>
            <Button variant="secondary" icon={FolderOpen} onClick={() => void chooseImport()}>
              {strings.list.importExcel}
            </Button>
          </>
        }
      />

      <div className={styles.content}>
        <div className={styles.filters}>
          <PartyFilter value={filters.party} onChange={(party) => list.change({ party })} />
          <div className={styles.type}>
            <SelectField
              label={strings.list.anyPropertyType}
              value={filters.propertyType}
              placeholder={strings.list.anyPropertyType}
              options={list.propertyTypes.map((o) => ({ value: o.value, label: o.label }))}
              onChange={(e) => list.change({ propertyType: e.target.value })}
            />
          </div>
          <div className={styles.place}>
            <SelectField
              label={strings.list.anyLocation}
              value={filters.locationId}
              placeholder={strings.list.anyLocation}
              options={list.areas.map((o) => ({ value: o.id, label: o.label }))}
              onChange={(e) => list.change({ locationId: e.target.value })}
            />
          </div>
          <div className={styles.stage}>
            <SelectField
              label={strings.list.anyStage}
              value={filters.stage}
              placeholder={strings.list.anyStage}
              options={list.stages.map((o) => ({ value: o.value, label: o.label }))}
              onChange={(e) => list.change({ stage: e.target.value })}
            />
          </div>
          <div className={styles.search}>
            <Field
              label={strings.list.searchLabel}
              type="search"
              icon={Search}
              placeholder={strings.list.searchPlaceholder}
              value={filters.search}
              onChange={(e) => list.change({ search: e.target.value })}
            />
          </div>
        </div>

        {notice && (
          <p role="status" className={`${styles.notice} text-small-strong`}>
            {notice}
          </p>
        )}

        {list.phase === 'loading' && (
          <p role="status" className={styles.message}>
            {strings.list.loading}
          </p>
        )}
        {list.phase === 'error' && (
          <div role="alert" className={styles.emptyBox}>
            <p className="text-heading">{strings.list.loadFailed}</p>
            {list.error && <p>{list.error}</p>}
            <Button onClick={list.retry}>{strings.list.tryAgain}</Button>
          </div>
        )}
        {list.phase === 'ready' && (
          <>
            <Table
              virtual
              caption={strings.list.tableCaption}
              columns={columns}
              rows={list.rows}
              rowKey={(r) => r.id}
              selectedKey={selected}
              onRowClick={(r) => setSelected(r.id)}
              onLastVisible={setLastVisible}
              empty={empty}
            />
            {list.rows.length > 0 && <p className={`${styles.footer} text-small`}>{footer}</p>}
          </>
        )}
      </div>

      <DeleteRequirementDialog
        target={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={(t) => {
          setDeleting(null);
          setSelected('');
          setNotice(strings.list.deletedNotice(t.name));
          list.reload();
        }}
      />
      {isAdmin && (
        <DeletedDialog
          open={showDeleted}
          onClose={() => setShowDeleted(false)}
          userName={userName}
          onRestored={(name) => {
            setNotice(strings.recycle.restored(name));
            list.reload();
          }}
        />
      )}
      <ImportDialog file={importFile} onClose={() => setImportFile(null)} onImported={() => list.reload()} />
    </div>
  );
}

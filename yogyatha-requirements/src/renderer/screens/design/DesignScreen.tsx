import { useState } from 'react';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { Dialog } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { FileTag } from '../../components/FileTag';
import { NavItem } from '../../components/NavItem';
import { PartyTag, type Party } from '../../components/PartyTag';
import { SegmentedSwitch } from '../../components/SegmentedSwitch';
import { SelectField } from '../../components/SelectField';
import { Table, type Column } from '../../components/Table';
import { Tabs } from '../../components/Tabs';
import { Toggle } from '../../components/Toggle';
import { FileText, MapPin, Phone, Plus } from '../../components/icons';
import { PageHeader } from '../../shell/PageHeader';
import { SyncStatus, type SyncState } from '../../shell/SyncStatus';
import { useSession } from '../../state/session';
import { strings } from '../../strings';
import styles from './DesignScreen.module.css';

interface Row {
  id: string;
  name: string;
  party: Party;
  location: string;
}

const rows: readonly Row[] = [
  { id: 'YR-0148', name: 'Karthik Raman', party: 'buyer', location: 'Velachery' },
  { id: 'YR-0147', name: 'Meena Iyer', party: 'seller', location: 'Adyar' },
  { id: 'YR-0146', name: 'Marudham Homes', party: 'builder', location: 'Sholinganallur' },
];

const columns: readonly Column<Row>[] = [
  { key: 'name', header: 'Name', render: (r) => r.name },
  { key: 'party', header: 'Party', render: (r) => <PartyTag party={r.party} /> },
  { key: 'location', header: 'Location', render: (r) => r.location },
];

const syncStates: readonly SyncState[] = [
  { kind: 'upToDate' },
  { kind: 'syncing' },
  { kind: 'offline', waiting: 3 },
  { kind: 'problem', message: 'Sync problem' },
];

const sizeOptions = [
  { value: '3bhk', label: '3 BHK' },
  { value: '2bhk', label: '2 BHK' },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={styles.section}>
      <h2 className="text-heading">{title}</h2>
      <div className={styles.row}>{children}</div>
    </section>
  );
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={styles.cell}>
      <span className="text-small">{label}</span>
      {children}
    </div>
  );
}

/** Every component in every state, to compare with the Figma Components section (node 2:29). */
export function DesignScreen() {
  const { user, switchDemoUser } = useSession();
  const isAdmin = user?.role === 'admin';
  const [party, setParty] = useState<Party>('buyer');
  const [on, setOn] = useState(true);
  const [off, setOff] = useState(false);
  const [chipA, setChipA] = useState(true);
  const [chipB, setChipB] = useState(false);
  const [tab, setTab] = useState('fields');
  const [dialog, setDialog] = useState(false);
  const [selected, setSelected] = useState('YR-0148');

  return (
    <>
      <PageHeader
        title={strings.pages.design.title}
        subtitle={strings.pages.design.subtitle}
        actions={
          <Button variant="secondary" onClick={() => void switchDemoUser(isAdmin ? 'u-priya' : 'u-admin')}>
            {isAdmin ? 'View as staff' : 'View as admin'}
          </Button>
        }
      />
      <div className={styles.page}>
        <Section title="Button">
          <Labelled label="Primary">
            <Button icon={Plus}>Button</Button>
          </Labelled>
          <Labelled label="Secondary">
            <Button variant="secondary" icon={Plus}>
              Button
            </Button>
          </Labelled>
          <Labelled label="Quiet">
            <Button variant="quiet" icon={Plus}>
              Button
            </Button>
          </Labelled>
          <Labelled label="Danger">
            <Button variant="danger" icon={Plus}>
              Button
            </Button>
          </Labelled>
          <Labelled label="Disabled">
            <Button disabled>Button</Button>
          </Labelled>
          <Labelled label="No icon">
            <Button>Save changes</Button>
          </Labelled>
        </Section>

        <Section title="Field">
          <Labelled label="Default">
            <Field label="Default" defaultValue="Value" icon={MapPin} />
          </Labelled>
          <Labelled label="Focus">
            <Field label="Focus" defaultValue="Value" icon={MapPin} forceFocus />
          </Labelled>
          <Labelled label="Error">
            <Field
              label="Error"
              defaultValue="90030 001"
              icon={Phone}
              error="This number has only 8 digits. A mobile number needs 10."
            />
          </Labelled>
          <Labelled label="Empty (placeholder)">
            <Field label="Empty" placeholder="10-digit mobile number" icon={Phone} />
          </Labelled>
          <Labelled label="Dropdown">
            <SelectField label="Size" options={sizeOptions} />
          </Labelled>
        </Section>

        <Section title="Toggle">
          <Labelled label="On">
            <Toggle checked={on} onChange={setOn} label="On example" />
          </Labelled>
          <Labelled label="Off">
            <Toggle checked={off} onChange={setOff} label="Off example" />
          </Labelled>
        </Section>

        <Section title="Party tag and File tag">
          <PartyTag party="buyer" />
          <PartyTag party="seller" />
          <PartyTag party="builder" />
          {(['XLSX', 'PDF', 'DOCX', 'PPTX', 'MD'] as const).map((t) => (
            <FileTag key={t} type={t} />
          ))}
        </Section>

        <Section title="Segmented switch">
          <SegmentedSwitch value={party} onChange={setParty} label="This is for" />
        </Section>

        <Section title="Chip">
          <Chip label="Title deed" selected={chipA} onToggle={setChipA} />
          <Chip label="Patta" selected={chipB} onToggle={setChipB} />
        </Section>

        <Section title="Nav item (on the navigation colour)">
          <div className={styles.dark}>
            <NavItem icon={FileText} label="Item" />
            <NavItem icon={FileText} label="Item" active />
          </div>
        </Section>

        <Section title="Sync status (title bar)">
          <div className={styles.dark}>
            {syncStates.map((s) => (
              <SyncStatus key={s.kind} state={s} />
            ))}
          </div>
        </Section>

        <Section title="Tabs">
          <Tabs
            label="Admin sections"
            tabs={[
              { id: 'fields', label: 'Form fields' },
              { id: 'lists', label: 'Dropdown lists' },
            ]}
            value={tab}
            onChange={setTab}
          />
        </Section>

        <Section title="Table (list rows, 58 px)">
          <div className={styles.wide}>
            <Table
              caption="Sample requirements"
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
              selectedKey={selected}
              onRowClick={(r) => setSelected(r.id)}
            />
          </div>
        </Section>

        <Section title="Table (admin rows, 42 px) and empty state">
          <div className={styles.wide}>
            <Table
              caption="Sample fields"
              density="admin"
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
            />
          </div>
          <div className={styles.wide}>
            <Table
              caption="Empty table"
              columns={columns}
              rows={[]}
              rowKey={(r: Row) => r.id}
              empty="Nothing here yet."
            />
          </div>
        </Section>

        <Section title="Dialog">
          <Button variant="secondary" onClick={() => setDialog(true)}>
            Open dialog
          </Button>
          <Dialog
            open={dialog}
            title="Delete Karthik Raman's requirement?"
            onClose={() => setDialog(false)}
            actions={
              <>
                <Button variant="secondary" onClick={() => setDialog(false)}>
                  Keep it
                </Button>
                <Button variant="danger" onClick={() => setDialog(false)}>
                  Delete requirement
                </Button>
              </>
            }
          >
            This removes the record, its photos and its call notes.
          </Dialog>
        </Section>
      </div>
    </>
  );
}

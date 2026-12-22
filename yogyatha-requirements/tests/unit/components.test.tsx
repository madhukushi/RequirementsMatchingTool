// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { Button } from '../../src/renderer/components/Button';
import { Field } from '../../src/renderer/components/Field';
import { Toggle } from '../../src/renderer/components/Toggle';
import { SegmentedSwitch } from '../../src/renderer/components/SegmentedSwitch';
import { Tabs } from '../../src/renderer/components/Tabs';
import { Table } from '../../src/renderer/components/Table';
import { PartyTag, type Party } from '../../src/renderer/components/PartyTag';

describe('Button', () => {
  it('renders each variant and fires onClick', () => {
    const onClick = vi.fn();
    render(
      <Button variant="danger" onClick={onClick}>
        Delete
      </Button>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('does not fire when disabled', () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Save
      </Button>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('Field', () => {
  it('shows the error message and marks the input invalid', () => {
    render(<Field label="Contact" error="This number has only 8 digits. A mobile number needs 10." />);
    const input = screen.getByLabelText('Contact');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('only 8 digits');
    expect(input).toHaveAccessibleDescription(/only 8 digits/);
  });
});

describe('Toggle', () => {
  it('is a switch that flips', () => {
    const onChange = vi.fn();
    render(<Toggle checked={false} onChange={onChange} label="Required" />);
    const sw = screen.getByRole('switch', { name: 'Required' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('SegmentedSwitch', () => {
  function Harness() {
    const [party, setParty] = useState<Party>('buyer');
    return <SegmentedSwitch value={party} onChange={setParty} label="This is for" />;
  }

  it('selects with click and moves with arrow keys', () => {
    render(<Harness />);
    expect(screen.getByRole('radio', { name: 'Buyer' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Builder' }));
    expect(screen.getByRole('radio', { name: 'Builder' })).toBeChecked();
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Builder' }), { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Buyer' })).toBeChecked();
  });
});

describe('Tabs', () => {
  it('switches tab on click', () => {
    const onChange = vi.fn();
    render(
      <Tabs
        label="Admin"
        tabs={[
          { id: 'a', label: 'Form fields' },
          { id: 'b', label: 'Dropdown lists' },
        ]}
        value="a"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('tab', { name: 'Form fields' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Dropdown lists' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});

describe('Table', () => {
  const columns = [{ key: 'n', header: 'Name', render: (r: { id: string; n: string }) => r.n }];

  it('marks the selected row and reports clicks', () => {
    const onRowClick = vi.fn();
    render(
      <Table
        caption="People"
        columns={columns}
        rows={[
          { id: '1', n: 'Asha' },
          { id: '2', n: 'Ravi' },
        ]}
        rowKey={(r) => r.id}
        selectedKey="2"
        onRowClick={onRowClick}
      />,
    );
    expect(screen.getByRole('row', { name: /Ravi/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('row', { name: /Asha/ }));
    expect(onRowClick).toHaveBeenCalledWith({ id: '1', n: 'Asha' });
  });

  it('shows the empty state', () => {
    render(
      <Table
        caption="People"
        columns={columns}
        rows={[]}
        rowKey={(r: { id: string }) => r.id}
        empty="Nothing here yet."
      />,
    );
    expect(screen.getByText('Nothing here yet.')).toBeInTheDocument();
  });
});

describe('PartyTag', () => {
  it('shows the party name', () => {
    render(<PartyTag party="seller" />);
    expect(screen.getByText('Seller')).toBeInTheDocument();
  });
});

// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { AppShell } from '../../src/renderer/shell/AppShell';
import { demoAdmin, demoStaff } from '../../src/renderer/state/session';

function shell(user = demoStaff, path = '/requirements', onNavigate = vi.fn()) {
  render(
    <AppShell path={path} user={user} sync={{ kind: 'upToDate' }} onNavigate={onNavigate}>
      <p>page</p>
    </AppShell>,
  );
  return onNavigate;
}

describe('AppShell', () => {
  it('shows the title bar, search bar and sync status', () => {
    shell();
    expect(screen.getByText('Yogyatha Requirements')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: /search records/i })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Shared database up to date');
  });

  it('marks the active nav item', () => {
    shell(demoStaff, '/workflow');
    expect(screen.getByRole('link', { name: 'Workflow' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Matches' })).not.toHaveAttribute('aria-current');
  });

  it('hides admin items from staff and shows them to admin', () => {
    const { unmount } = render(<></>);
    unmount();
    shell(demoStaff);
    expect(screen.queryByText('Form settings')).not.toBeInTheDocument();
    expect(screen.getByText('Sales team')).toBeInTheDocument();
  });

  it('shows Form settings and the admin user block for admin', () => {
    shell(demoAdmin);
    expect(screen.getByRole('link', { name: 'Form settings' })).toBeInTheDocument();
    expect(screen.getByText('Managing director')).toBeInTheDocument();
  });

  it('navigates from the New requirement button and nav links', () => {
    const onNavigate = shell();
    fireEvent.click(screen.getByRole('button', { name: 'New requirement' }));
    expect(onNavigate).toHaveBeenCalledWith('/new');
    fireEvent.click(screen.getByRole('link', { name: 'Ask AI' }));
    expect(onNavigate).toHaveBeenCalledWith('/ask-ai');
  });

  it('Ctrl+K focuses the search bar', () => {
    shell();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });
});

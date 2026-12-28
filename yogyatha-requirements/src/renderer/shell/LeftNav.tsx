import { Lock, Plus, Users } from '../components/icons';
import { Button } from '../components/Button';
import { NavItem } from '../components/NavItem';
import { matchesIdFromPath, newPath, recordIdFromPath, routes } from '../routes';
import { strings } from '../strings';
import type { SessionUser } from '../state/session';
import styles from './LeftNav.module.css';

interface LeftNavProps {
  path: string;
  user: SessionUser;
  onNavigate: (path: string) => void;
}

export function LeftNav({ path, user, onNavigate }: LeftNavProps) {
  const isAdmin = user.role === 'admin';
  const items = routes.filter((r) => r.nav && !r.adminOnly);
  const adminItems = isAdmin ? routes.filter((r) => r.nav && r.adminOnly) : [];
  const UserIcon = isAdmin ? Lock : Users;

  const link = (to: string) => ({
    href: `#${to}`,
    onClick: (e: React.MouseEvent) => {
      e.preventDefault();
      onNavigate(to);
    },
  });

  return (
    <nav className={styles.nav} aria-label={strings.nav.mainLabel}>
      <Button
        variant="secondary"
        icon={Plus}
        className={styles.newButton}
        onClick={() => onNavigate(newPath)}
      >
        {strings.nav.newRequirement}
      </Button>

      <div className={styles.items}>
        {items.map((r) =>
          r.icon ? (
            <NavItem
              key={r.path}
              icon={r.icon}
              label={r.navLabel ?? r.title}
              active={
                path === r.path ||
                (r.path === '/requirements' && recordIdFromPath(path) !== undefined) ||
                (r.path === '/matches' && matchesIdFromPath(path) !== undefined)
              }
              {...link(r.path)}
            />
          ) : null,
        )}
      </div>

      {adminItems.length > 0 && (
        <div className={styles.items}>
          <div className={styles.adminHeader}>
            <span className="text-small-strong">{strings.nav.adminLabel}</span>
          </div>
          {adminItems.map((r) =>
            r.icon ? (
              <NavItem
                key={r.path}
                icon={r.icon}
                label={r.navLabel ?? r.title}
                active={path === r.path}
                {...link(r.path)}
              />
            ) : null,
          )}
        </div>
      )}

      <div className={styles.user}>
        <UserIcon size={18} aria-hidden="true" />
        <div>
          <div className="text-small-strong">{user.name}</div>
          <div className={`${styles.team} text-small`}>{user.team}</div>
        </div>
      </div>
    </nav>
  );
}

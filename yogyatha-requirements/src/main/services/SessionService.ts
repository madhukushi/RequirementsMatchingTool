import type { Role, SessionInfo, UserRecord } from '../../shared/types';
import type { LocalCache } from '../storage/LocalCache';
import { ServiceError } from './errors';

/**
 * Who is using the app. Roles come from the Users table (docs/07 decision 2). Google sign-in arrives in phase 10;
 * until then demo mode starts as a chosen sample user. The main process checks the role on every admin call.
 */
export class SessionService {
  private userId: string | null;

  constructor(
    private readonly cache: LocalCache,
    startUserId: string | null,
    private readonly demo: boolean,
  ) {
    this.userId = startUserId;
  }

  private find(): UserRecord | null {
    if (!this.userId) return null;
    const u = this.cache.get('users', this.userId);
    return u && u.active && !u.deletedAt ? u : null;
  }

  current(): SessionInfo | null {
    const user = this.find();
    return user ? { user, role: user.role, demo: this.demo } : null;
  }

  requireUser(): UserRecord {
    const user = this.find();
    if (!user) throw new ServiceError('NOT_SIGNED_IN', 'Sign in to continue.');
    return user;
  }

  requireAdmin(): UserRecord {
    const user = this.requireUser();
    if (user.role !== 'admin') throw new ServiceError('FORBIDDEN', 'Only an admin can do this.');
    return user;
  }

  isRole(role: Role): boolean {
    return this.find()?.role === role;
  }

  users(): UserRecord[] {
    this.requireUser();
    return this.cache.list('users').filter((u) => u.active);
  }

  /** Demo mode only: lets the design page and tests switch between staff and admin. */
  switchDemoUser(userId: string): SessionInfo {
    if (!this.demo) throw new ServiceError('FORBIDDEN', 'Switching user is only possible in demo mode.');
    const user = this.cache.get('users', userId);
    if (!user || !user.active) throw new ServiceError('NOT_FOUND', 'That user does not exist.');
    this.userId = userId;
    return { user, role: user.role, demo: true };
  }
}

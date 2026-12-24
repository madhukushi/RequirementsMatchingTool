import { create } from 'zustand';

export type Role = 'staff' | 'admin';

export interface SessionUser {
  id: string;
  name: string;
  team: string;
  role: Role;
}

type Status = 'loading' | 'ready' | 'signedOut' | 'error';

interface SessionState {
  status: Status;
  user: SessionUser | null;
  /** The app is running on sample data that is not shared with anyone. */
  demo: boolean;
  error: string | null;
  load: () => Promise<void>;
  /** Demo mode only: switches between the sample staff and admin users. */
  switchDemoUser: (userId: string) => Promise<void>;
}

/** Sample users from the design. Used by component tests. */
export const demoStaff: SessionUser = { id: 'u-priya', name: 'Priya S', team: 'Sales team', role: 'staff' };
export const demoAdmin: SessionUser = {
  id: 'u-admin',
  name: 'Admin',
  team: 'Managing director',
  role: 'admin',
};

export const useSession = create<SessionState>((set) => ({
  status: 'loading',
  user: null,
  demo: false,
  error: null,

  async load() {
    set({ status: 'loading', error: null });
    try {
      const res = await window.api.session.current();
      if (!res.ok) set({ status: 'error', error: res.message });
      else if (!res.data) set({ status: 'signedOut', user: null });
      else
        set({
          status: 'ready',
          demo: res.data.demo,
          user: {
            id: res.data.user.id,
            name: res.data.user.name,
            team: res.data.user.team,
            role: res.data.role,
          },
        });
    } catch {
      set({ status: 'error', error: 'The app could not reach its background service.' });
    }
  },

  async switchDemoUser(userId) {
    const res = await window.api.session.switchDemoUser(userId);
    if (res.ok)
      set({
        user: {
          id: res.data.user.id,
          name: res.data.user.name,
          team: res.data.user.team,
          role: res.data.role,
        },
      });
  },
}));

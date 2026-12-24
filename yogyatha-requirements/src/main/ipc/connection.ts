import { app } from 'electron';
import { z } from 'zod';
import { channels } from '../../shared/channels';
import { toServiceError } from '../google/ConnectionService';
import type { Runtime } from '../runtime';
import { ServiceError } from '../services/errors';
import { handle } from './handle';

const none = z.undefined();

/** Sign-in and Sheet choice. Registered at start-up, because they are needed before the app has a backend. */
export function registerConnectionHandlers(runtime: Runtime): void {
  const c = channels.connection;
  const conn = runtime.connection;
  /** Wraps a call so Google failures reach the screen as a plain message. */
  const guarded = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      throw toServiceError(err);
    }
  };

  handle(c.status, none, () => conn.status());

  handle(c.signIn, none, () =>
    guarded(async () => {
      const wasOpen = runtime.backend !== null;
      await conn.signIn();
      // Signed in again while the app was open: carry on where it was.
      if (wasOpen) void runtime.backend?.engine.syncNow();
      else await runtime.activate();
      runtime.broadcastConnection();
      return conn.status();
    }),
  );
  handle(c.cancelSignIn, none, () => (conn.cancelSignIn(), null));

  handle(c.signOut, none, () => {
    const status = conn.signOut();
    runtime.broadcastConnection();
    return status;
  });

  handle(c.createSheet, z.object({ title: z.string().trim().min(1).max(100).optional() }), (x) =>
    guarded(async () => {
      runtime.requireAdminIfOpen();
      await conn.createSheet(x.title);
      return runtime.activate();
    }),
  );

  handle(c.connectSheet, z.object({ link: z.string().min(1).max(400) }), (x) =>
    guarded(async () => {
      runtime.requireAdminIfOpen();
      await conn.connectSheet(x.link);
      return runtime.activate();
    }),
  );

  handle(c.forgetSheet, none, () => {
    runtime.requireAdminIfOpen();
    const status = conn.forgetSheet();
    // The open backend belongs to the old Sheet, so the app starts again to leave it.
    setTimeout(() => {
      app.relaunch();
      app.exit(0);
    }, 200);
    return status;
  });

  handle(c.retry, none, () =>
    guarded(async () => {
      conn.clearBlocked();
      return runtime.activate();
    }),
  );

  // Leaving the sample data for the real thing. Only a demo copy can, and only its admin.
  handle(c.useGoogle, none, () => {
    if (!__DEMO_MODE__) throw new ServiceError('FORBIDDEN', 'This copy has no sample data.');
    runtime.requireAdminIfOpen();
    conn.signOut();
    conn.forgetSheet();
    runtime.rememberGoogleChoice();
    setTimeout(() => {
      app.relaunch();
      app.exit(0);
    }, 200);
    return conn.status();
  });
}

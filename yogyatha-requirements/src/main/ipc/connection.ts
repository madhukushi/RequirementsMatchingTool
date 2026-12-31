import { app } from 'electron';
import { z } from 'zod';
import { channels } from '../../shared/channels';
import { toServiceError } from '../google/ConnectionService';
import type { Runtime } from '../runtime';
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

  handle(c.status, none, () => runtime.status());

  handle(c.signIn, none, () =>
    guarded(async () => {
      const wasOpen = runtime.backend !== null;
      await conn.signIn();
      // Signed in again while the app was open: carry on where it was.
      if (wasOpen) void runtime.backend?.engine.syncNow();
      else await runtime.activate();
      runtime.broadcastConnection();
      return runtime.status();
    }),
  );
  handle(c.cancelSignIn, none, () => (conn.cancelSignIn(), null));

  handle(c.signOut, none, () => {
    conn.signOut();
    runtime.broadcastConnection();
    return runtime.status();
  });

  handle(c.signInOneDrive, none, () => guarded(() => runtime.signInOneDrive()));
  handle(c.cancelOneDriveSignIn, none, () => (runtime.cancelOneDriveSignIn(), null));
  handle(c.signOutOneDrive, none, () => runtime.signOutOneDrive());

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

  handle(c.useGoogleDrive, z.object({ folderLink: z.string().trim().max(1000).optional() }), (x) =>
    guarded(() => runtime.useGoogleDrive(x.folderLink)),
  );

  handle(c.useOneDrive, z.object({ workbookLink: z.string().trim().max(2000).optional() }), (x) =>
    guarded(() => runtime.useOneDrive(x.workbookLink)),
  );

  handle(c.useGoogleSheet, none, () => guarded(async () => runtime.useGoogleSheet()));

  handle(c.forgetSheet, none, () => {
    runtime.requireAdminIfOpen();
    const status = conn.forgetSheet();
    runtime.activeStorage.clearActive();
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

  // Kept for older renderer clients; selecting Google Sheet no longer clears another provider's settings.
  handle(c.useGoogle, none, () => {
    runtime.requireAdminIfOpen();
    return runtime.useGoogleSheet();
  });
}

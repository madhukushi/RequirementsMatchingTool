import { ipcMain } from 'electron';
import { ZodError, type ZodType } from 'zod';
import type { IpcResult } from '../../shared/ipc';
import { ServiceError } from '../services/errors';

/** Turns anything thrown into the { ok: false } shape. Unexpected errors never leak their details to the renderer. */
export function toIpcError(err: unknown): IpcResult<never> {
  if (err instanceof ServiceError) return { ok: false, code: err.code, message: err.message };
  if (err instanceof ZodError) {
    const issue = err.issues[0];
    return { ok: false, code: 'VALIDATION', message: issue?.message ?? 'The request was not valid.' };
  }
  console.error('IPC handler failed', err instanceof Error ? err.name : 'unknown error');
  return { ok: false, code: 'INTERNAL', message: 'Something went wrong. Try again.' };
}

/**
 * Registers one handler. The argument is checked with Zod before it reaches any code, and the result is wrapped as
 * { ok, data } or { ok: false, code, message }.
 */
export function handle<S extends ZodType, O>(
  channel: string,
  schema: S,
  fn: (arg: S['_output']) => O | Promise<O>,
): void {
  ipcMain.handle(channel, async (_event, raw: unknown): Promise<IpcResult<Awaited<O>>> => {
    try {
      const arg = schema.parse(raw);
      return { ok: true, data: await fn(arg) };
    } catch (err) {
      return toIpcError(err);
    }
  });
}

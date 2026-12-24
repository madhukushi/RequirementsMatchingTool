export type ServiceErrorCode =
  'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION' | 'STALE' | 'NOT_SIGNED_IN' | 'OFFLINE';

/** An expected failure the user can understand. IPC turns it into { ok: false, code, message }. */
export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}

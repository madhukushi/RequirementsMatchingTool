import type { AuditAction } from '../../shared/types';
import { nowIso, type ServiceContext } from './context';

/** Appends to the audit log. Rows are never edited or deleted. */
export function writeAudit(
  ctx: ServiceContext,
  action: AuditAction,
  entity: string,
  entityId: string,
  summary: string,
): void {
  const user = ctx.session.requireUser();
  const now = nowIso(ctx);
  ctx.cache.createLocal(
    'auditLog',
    {
      id: ctx.newId(),
      version: 0,
      createdAt: now,
      updatedAt: now,
      updatedBy: user.id,
      at: now,
      userId: user.id,
      computerId: ctx.computerId,
      action,
      entity,
      entityId,
      summary,
    },
    now,
  );
}

/**
 * Unified Append-Only Audit Log (`qy.audit.log`) for Cashbook, Debts, Budgets, and Settings.
 *
 * Records who performed the action (local device/book user), action kind (CREATE / UPDATE / CANCEL),
 * section, summary, timestamp, and before/after snapshots without ever mutating past rows.
 */

import { newId } from './ids';
import { defineStore } from './storage';

export type AuditArea = 'cashbook' | 'debts' | 'budgets' | 'settings' | 'backup';
export type AuditAction = 'CREATE' | 'UPDATE' | 'CANCEL';

export interface AuditEvent {
  readonly id: string;
  readonly timestamp: number;
  readonly actor: string;
  readonly area: AuditArea;
  readonly action: AuditAction;
  readonly entityId: string;
  readonly summary: string;
  readonly before: string | null;
  readonly after: string | null;
}

function isAuditArea(v: unknown): v is AuditArea {
  return v === 'cashbook' || v === 'debts' || v === 'budgets' || v === 'settings' || v === 'backup';
}

function isAuditAction(v: unknown): v is AuditAction {
  return v === 'CREATE' || v === 'UPDATE' || v === 'CANCEL';
}

function isAuditEvent(v: unknown): v is AuditEvent {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.timestamp === 'number' &&
    typeof r.actor === 'string' &&
    isAuditArea(r.area) &&
    isAuditAction(r.action) &&
    typeof r.entityId === 'string' &&
    typeof r.summary === 'string' &&
    (r.before === null || typeof r.before === 'string') &&
    (r.after === null || typeof r.after === 'string')
  );
}

export const unifiedAuditStore = defineStore<readonly AuditEvent[]>('qy.audit.log', {
  version: 1,
  initial: () => [],
  validate: (v): v is readonly AuditEvent[] => Array.isArray(v) && v.every(isAuditEvent),
});

const MAX_AUDIT_ROWS = 500;

export interface RecordAuditInput {
  readonly area: AuditArea;
  readonly action: AuditAction;
  readonly entityId: string;
  readonly summary: string;
  readonly before?: string | null;
  readonly after?: string | null;
  readonly actor?: string;
}

/** Appends a single immutable audit event to `qy.audit.log`. */
export function recordAuditEvent(input: RecordAuditInput): AuditEvent {
  const row: AuditEvent = {
    id: newId(),
    timestamp: Date.now(),
    actor: input.actor ?? 'المستخدم المحلي',
    area: input.area,
    action: input.action,
    entityId: input.entityId,
    summary: input.summary,
    before: input.before ?? null,
    after: input.after ?? null,
  };
  unifiedAuditStore.update((current) => {
    const next = [...current, row];
    return next.length > MAX_AUDIT_ROWS ? next.slice(next.length - MAX_AUDIT_ROWS) : next;
  });
  return row;
}

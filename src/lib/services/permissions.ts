import type { User } from '../system/repo';

/**
 * Who may see or change whose week. Keep every rule here so the web app and MCP agree.
 * - Admins: everything.
 * - Kids: see their own week and the other kids' weeks (not admins'); change only their own data.
 */
export function canView(actor: User, target: User): boolean {
  if (actor.role === 'admin') return true;
  return target.id === actor.id || target.role === 'kid';
}

export function canEdit(actor: User, target: User): boolean {
  return actor.role === 'admin' || actor.id === target.id;
}

/** Only admins may undo ticks, change points, approve suggestions, invite people or set timetables. */
export function isAdmin(actor: User): boolean {
  return actor.role === 'admin';
}

export class ForbiddenError extends Error {
  constructor(message = 'Brak uprawnień') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export function assert(condition: boolean, message?: string): asserts condition {
  if (!condition) throw new ForbiddenError(message);
}

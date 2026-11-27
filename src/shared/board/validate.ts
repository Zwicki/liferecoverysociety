import {
  BOARD_ROLES,
  DOC_TYPES,
  MEETING_TYPES,
  MOTION_TYPES,
  VOTE_CHOICES,
  VOTE_METHODS,
  type BoardRole,
  type DocType,
  type MeetingType,
  type MotionType,
  type VoteChoice,
  type VoteMethod,
} from './constants';

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export const MAX_TITLE = 200;
export const MAX_TEXT = 20000;
export const MAX_MOTION_TEXT = 4000;
export const MAX_DOC_BODY = 200000;

export function assertRecord(value: unknown, label = 'body'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(`${label} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

export function assertNonEmptyString(value: unknown, field: string, maxLen = MAX_TITLE): string {
  if (typeof value !== 'string') throw new ValidationError(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new ValidationError(`${field} is required`);
  if (trimmed.length > maxLen) throw new ValidationError(`${field} must be at most ${maxLen} characters`);
  return trimmed;
}

export function assertOptionalString(value: unknown, field: string, maxLen = MAX_TITLE): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new ValidationError(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length > maxLen) throw new ValidationError(`${field} must be at most ${maxLen} characters`);
  return trimmed;
}

/** Like assertOptionalString but allows the empty string as a meaningful value (e.g. "delete this text"). */
export function assertStringAllowEmpty(value: unknown, field: string, maxLen = MAX_TEXT): string {
  if (typeof value !== 'string') throw new ValidationError(`${field} must be a string`);
  if (value.length > maxLen) throw new ValidationError(`${field} must be at most ${maxLen} characters`);
  return value;
}

export function assertOrgId(value: unknown): string {
  const s = assertNonEmptyString(value, 'organizationId', 64);
  if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(s)) {
    throw new ValidationError('organizationId must be lowercase letters, numbers, hyphens, or underscores');
  }
  return s;
}

export function assertDocId(value: unknown, field: string): string {
  const s = assertNonEmptyString(value, field, 128);
  if (!/^[a-zA-Z0-9_\-.:@]+$/.test(s)) throw new ValidationError(`${field} contains invalid characters`);
  return s;
}

export function assertEmail(value: unknown, field = 'email'): string {
  const s = assertNonEmptyString(value, field, 256).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new ValidationError(`${field} must be a valid email address`);
  return s;
}

export function assertBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new ValidationError(`${field} must be true or false`);
  return value;
}

export function assertOptionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  return assertBoolean(value, field);
}

export function assertInt(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new ValidationError(`${field} must be a whole number`);
  if (value < min || value > max) throw new ValidationError(`${field} must be between ${min} and ${max}`);
  return value;
}

export function assertEnum<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new ValidationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

export const assertBoardRole = (v: unknown, f = 'role'): BoardRole => assertEnum(v, f, BOARD_ROLES);
export const assertDocType = (v: unknown, f = 'docType'): DocType => assertEnum(v, f, DOC_TYPES);
export const assertMeetingType = (v: unknown, f = 'meetingType'): MeetingType => assertEnum(v, f, MEETING_TYPES);
export const assertMotionType = (v: unknown, f = 'motionType'): MotionType => assertEnum(v, f, MOTION_TYPES);
export const assertVoteChoice = (v: unknown, f = 'vote'): VoteChoice => assertEnum(v, f, VOTE_CHOICES);
export const assertVoteMethod = (v: unknown, f = 'voteMethod'): VoteMethod => assertEnum(v, f, VOTE_METHODS);

export function assertIsoDateOnly(value: unknown, field: string): string | undefined {
  const s = assertOptionalString(value, field, 10);
  if (!s) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) {
    throw new ValidationError(`${field} must be a date in YYYY-MM-DD format`);
  }
  return s;
}

export function assertIsoDateTime(value: unknown, field: string): string {
  const s = assertNonEmptyString(value, field, 40);
  if (Number.isNaN(Date.parse(s))) throw new ValidationError(`${field} must be a valid date/time`);
  return new Date(s).toISOString();
}

/** Add whole months to a YYYY-MM-DD date, returning YYYY-MM-DD. */
export function addMonthsIso(dateIso: string, months: number): string {
  const d = new Date(`${dateIso}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

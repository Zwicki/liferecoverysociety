import { sha256Hex } from '../../../src/shared/board/hash';
import { ValidationError } from '../../../src/shared/board/validate';
import { BoardConfigError } from './firebaseAdmin';

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (msg: string) => new HttpError(400, 'bad_request', msg);
export const unauthorized = (msg = 'Please sign in.') => new HttpError(401, 'unauthorized', msg);
export const forbidden = (msg = 'You do not have permission to do that.') => new HttpError(403, 'forbidden', msg);
export const notFound = (msg = 'Not found.') => new HttpError(404, 'not_found', msg);
export const conflict = (msg: string) => new HttpError(409, 'conflict', msg);

function allowedOrigins(): string[] {
  return (process.env.BOARD_ALLOWED_ORIGINS ||
    'https://liferecoverysociety.org,https://www.liferecoverysociety.org,http://localhost:8888,http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const list = allowedOrigins();
  const allowed =
    list.includes(origin) || /^https:\/\/[a-z0-9-]+--liferecoverysociety\.netlify\.app$/.test(origin);
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
    'Cache-Control': 'no-store',
  };
  if (allowed) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

export function json(req: Request, data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ ok: true, data }), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(req), ...extraHeaders },
  });
}

export function errorResponse(req: Request, err: unknown): Response {
  let status = 500;
  let code = 'server_error';
  let message = 'Something went wrong. Please try again.';
  if (err instanceof HttpError) {
    status = err.status;
    code = err.code;
    message = err.message;
  } else if (err instanceof ValidationError) {
    status = 400;
    code = 'validation_error';
    message = err.message;
  } else if (err instanceof BoardConfigError) {
    status = 503;
    code = 'not_configured';
    message = err.message;
  } else {
    // Never log request bodies (may contain governance content); log only the error.
    console.error('[board] unexpected error:', err instanceof Error ? err.message : err);
  }
  return new Response(JSON.stringify({ ok: false, error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(req) },
  });
}

/** Wrap a handler with CORS preflight + uniform error handling. */
export function boardHandler(fn: (req: Request, ctx: { ip?: string }) => Promise<Response>) {
  return async (req: Request, context?: { ip?: string }): Promise<Response> => {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(req) });
    }
    try {
      return await fn(req, { ip: context?.ip });
    } catch (err) {
      return errorResponse(req, err);
    }
  };
}

export async function readJson(req: Request, maxBytes = 400_000): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > maxBytes) throw badRequest('Request is too large.');
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw badRequest('Request body must be valid JSON.');
  }
}

export function getAction(req: Request): string {
  return new URL(req.url).searchParams.get('action') || '';
}

export function getQuery(req: Request, key: string): string | null {
  return new URL(req.url).searchParams.get(key);
}

export async function getClientMeta(req: Request, ip?: string): Promise<{ ipHash: string; userAgent: string }> {
  const rawIp =
    ip ||
    req.headers.get('x-nf-client-connection-ip') ||
    (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown';
  const salt = process.env.AUDIT_HASH_SALT || 'lrs-board-default-salt';
  return {
    ipHash: (await sha256Hex(`${rawIp}|${salt}`)).slice(0, 32),
    userAgent: (req.headers.get('user-agent') || 'unknown').slice(0, 300),
  };
}

export function publicBaseUrl(): string {
  return (process.env.BOARD_PUBLIC_BASE_URL || 'https://liferecoverysociety.org').replace(/\/$/, '');
}

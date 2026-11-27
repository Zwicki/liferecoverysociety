import { boardAuth, BOARD_ORG_ID } from './firebaseClient';

export class BoardApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/**
 * Call a board Netlify function with the caller's Firebase ID token.
 * `path` like 'board-documents?action=create'. organizationId is added automatically.
 */
export async function boardFetch<T = unknown>(
  path: string,
  options: { method?: Method; body?: Record<string, unknown>; raw?: boolean } = {}
): Promise<T> {
  const method = options.method || (options.body ? 'POST' : 'GET');
  const user = boardAuth.currentUser;
  if (!user) throw new BoardApiError('Please sign in.', 'unauthorized', 401);
  const token = await user.getIdToken();
  let url = `/api/${path}`;
  const init: RequestInit = {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  };
  if (method === 'GET') {
    url += `${url.includes('?') ? '&' : '?'}organizationId=${encodeURIComponent(BOARD_ORG_ID)}`;
  } else {
    init.body = JSON.stringify({ organizationId: BOARD_ORG_ID, ...(options.body || {}) });
  }
  const res = await fetch(url, init);
  if (options.raw) {
    if (!res.ok) throw new BoardApiError('Download failed.', 'download_failed', res.status);
    return res as unknown as T;
  }
  let payload: { ok: boolean; data?: T; error?: { code: string; message: string } };
  try {
    payload = await res.json();
  } catch {
    throw new BoardApiError(
      res.status === 404 ? 'Board server function not found (is it deployed?).' : 'Unexpected server response.',
      'bad_response',
      res.status
    );
  }
  if (!payload.ok) {
    throw new BoardApiError(payload.error?.message || 'Request failed.', payload.error?.code || 'error', res.status);
  }
  return payload.data as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof BoardApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong.';
}

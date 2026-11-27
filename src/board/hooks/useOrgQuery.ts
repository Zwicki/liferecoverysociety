import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit as fsLimit,
  onSnapshot,
  orderBy,
  query,
  where,
  type QueryConstraint,
  type DocumentData,
} from 'firebase/firestore';
import { boardDb, BOARD_ORG_ID } from '../firebaseClient';

/** Convert Firestore Timestamps to ISO strings recursively so UI code handles plain data. */
export function plain<T>(data: DocumentData): T {
  const walk = (v: unknown): unknown => {
    if (v && typeof v === 'object') {
      const rec = v as Record<string, unknown>;
      if (typeof rec.toDate === 'function') return (rec.toDate as () => Date)().toISOString();
      if (Array.isArray(v)) return v.map(walk);
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(rec)) out[k] = walk(val);
      return out;
    }
    return v;
  };
  return walk(data) as T;
}

export interface QueryState<T> {
  data: T[];
  loading: boolean;
  error: string | null;
}

/**
 * Live query on an lrs_board_* collection. ALWAYS scoped by organizationId (required by security rules).
 * `filters`: [field, value] equality pairs. Pass `enabled=false` to skip.
 */
export function useOrgCollection<T>(
  collectionName: string,
  opts: {
    filters?: Array<[string, unknown]>;
    order?: [string, 'asc' | 'desc'];
    limit?: number;
    enabled?: boolean;
  } = {}
): QueryState<T & { id: string }> {
  const [state, setState] = useState<QueryState<T & { id: string }>>({ data: [], loading: true, error: null });
  const key = JSON.stringify([collectionName, opts.filters, opts.order, opts.limit, opts.enabled]);

  useEffect(() => {
    if (opts.enabled === false) {
      setState({ data: [], loading: false, error: null });
      return;
    }
    const constraints: QueryConstraint[] = [where('organizationId', '==', BOARD_ORG_ID)];
    for (const [f, v] of opts.filters || []) constraints.push(where(f, '==', v));
    if (opts.order) constraints.push(orderBy(opts.order[0], opts.order[1]));
    if (opts.limit) constraints.push(fsLimit(opts.limit));
    const q = query(collection(boardDb, collectionName), ...constraints);
    setState((s) => ({ ...s, loading: true }));
    return onSnapshot(
      q,
      (snap) => setState({ data: snap.docs.map((d) => ({ id: d.id, ...plain<T>(d.data()) })), loading: false, error: null }),
      (err) => {
        const msg = err.message.includes('index')
          ? 'This view needs a database index that is still being created. Try again in a few minutes.'
          : err.code === 'permission-denied'
            ? 'You do not have access to this information.'
            : err.message;
        setState({ data: [], loading: false, error: msg });
      }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state;
}

export function useOrgDoc<T>(collectionName: string, id: string | null | undefined) {
  const [state, setState] = useState<{ data: (T & { id: string }) | null; loading: boolean; error: string | null }>({
    data: null,
    loading: true,
    error: null,
  });
  useEffect(() => {
    if (!id) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    return onSnapshot(
      doc(boardDb, collectionName, id),
      (snap) => setState({ data: snap.exists() ? { id: snap.id, ...plain<T>(snap.data()) } : null, loading: false, error: null }),
      (err) => setState({ data: null, loading: false, error: err.code === 'permission-denied' ? 'You do not have access.' : err.message })
    );
  }, [collectionName, id]);
  return state;
}

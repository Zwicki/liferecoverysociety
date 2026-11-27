import { initializeApp, getApps, cert, type App } from 'firebase-admin/app';
import {
  getFirestore,
  FieldValue,
  Timestamp,
  type Firestore,
  type Transaction,
  type DocumentReference,
  type CollectionReference,
} from 'firebase-admin/firestore';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';

/**
 * Firebase Admin bootstrap for the Board Governance Suite.
 *
 * PRIVACY GUARD (Layer 4, Zero PHI): The Admin SDK bypasses security rules, so this module
 * never exports the raw Firestore instance. All access goes through boardCollection()/boardDoc(),
 * which only allow `lrs_board_*` collections, plus usersDoc() for the narrowly scoped
 * `users/{uid}` appRoles.lifeRecoverySociety sync.
 */

export const DEFAULT_PROJECT_ID = 'gen-lang-client-0262683249';
export const DEFAULT_DATABASE_ID = 'ai-studio-pushforrecovery-266b51cc-47ce-45d9-8a5c-8c9f3d08c846';
export const DEFAULT_STORAGE_BUCKET = 'gen-lang-client-0262683249.firebasestorage.app';

export class BoardConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BoardConfigError';
  }
}

let cachedApp: App | null = null;
let cachedDb: Firestore | null = null;

function getAdminApp(): App {
  if (cachedApp) return cachedApp;
  const existing = getApps().find((a) => a.name === 'lrs-board');
  if (existing) {
    cachedApp = existing;
    return existing;
  }
  const projectId = process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const rawKey = process.env.FIREBASE_PRIVATE_KEY;
  if (!clientEmail || !rawKey) {
    throw new BoardConfigError(
      'Board portal server is not configured yet (missing FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY in Netlify environment variables).'
    );
  }
  // Accept the PEM directly (with real or escaped newlines) or base64-encoded PEM.
  const pem = rawKey.includes('BEGIN') ? rawKey : Buffer.from(rawKey.trim(), 'base64').toString('utf8');
  const privateKey = pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem;
  cachedApp = initializeApp(
    {
      credential: cert({ projectId, clientEmail, privateKey }),
      projectId,
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET || DEFAULT_STORAGE_BUCKET,
    },
    'lrs-board'
  );
  return cachedApp;
}

function rawDb(): Firestore {
  if (cachedDb) return cachedDb;
  cachedDb = getFirestore(getAdminApp(), process.env.FIRESTORE_DATABASE_ID || DEFAULT_DATABASE_ID);
  return cachedDb;
}

export function assertBoardCollectionName(name: string): void {
  if (!/^lrs_board_[a-z_]+$/.test(name)) {
    throw new Error(`Privacy guard: board functions may only access lrs_board_* collections (attempted "${name}").`);
  }
}

export function boardCollection(name: string): CollectionReference {
  assertBoardCollectionName(name);
  return rawDb().collection(name);
}

export function boardDoc(name: string, id: string): DocumentReference {
  assertBoardCollectionName(name);
  if (!id || id.includes('/')) throw new Error('Invalid document id');
  return rawDb().collection(name).doc(id);
}

/** Narrow escape hatch: canonical identity doc, used ONLY to read name/email and sync appRoles.lifeRecoverySociety. */
export function usersDoc(uid: string): DocumentReference {
  if (!uid || uid.includes('/')) throw new Error('Invalid uid');
  return rawDb().collection('users').doc(uid);
}

export function runBoardTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return rawDb().runTransaction(fn);
}

export function boardBatch() {
  return rawDb().batch();
}

export function adminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function boardBucket() {
  return getStorage(getAdminApp()).bucket(process.env.FIREBASE_STORAGE_BUCKET || DEFAULT_STORAGE_BUCKET);
}

export { FieldValue, Timestamp };
export type { Transaction, DocumentReference };

/** Standard audit fields for a new document. */
export function newAuditFields(organizationId: string, actorUid: string) {
  const now = Timestamp.now();
  return {
    organizationId,
    schemaVersion: 1 as const,
    createdAt: now,
    createdBy: actorUid,
    updatedAt: now,
    updatedBy: actorUid,
  };
}

export function touchFields(actorUid: string) {
  return { updatedAt: Timestamp.now(), updatedBy: actorUid };
}

/** Convert Firestore data (with Timestamps) into plain JSON for HTTP responses. */
export function serialize<T = unknown>(value: unknown): T {
  return JSON.parse(
    JSON.stringify(value, (_k, v) => {
      if (v instanceof Timestamp) return v.toDate().toISOString();
      return v;
    })
  ) as T;
}

export function docWithId<T>(snap: FirebaseFirestore.DocumentSnapshot): (T & { id: string }) | null {
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() as T) };
}

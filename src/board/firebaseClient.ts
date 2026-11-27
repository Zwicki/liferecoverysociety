import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

/**
 * Board-portal-only Firebase client. IMPORTANT: import this file ONLY from within src/board/
 * so the public site bundle never includes the Firebase SDK.
 * Shared ecosystem project gen-lang-client-0262683249 (public web config, not secrets).
 */
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyB1k6AXdXMpH6O7ohmSIURm6ql1r8ud21I',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'gen-lang-client-0262683249.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'gen-lang-client-0262683249',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'gen-lang-client-0262683249.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '63873202408',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:63873202408:web:5caae2bc3237db1f67315d',
};

const DATABASE_ID =
  import.meta.env.VITE_FIRESTORE_DATABASE_ID || 'ai-studio-pushforrecovery-266b51cc-47ce-45d9-8a5c-8c9f3d08c846';

export const BOARD_ORG_ID: string = import.meta.env.VITE_BOARD_DEFAULT_ORG_ID || 'lrs';

const app: FirebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const boardAuth: Auth = getAuth(app);
export const boardDb: Firestore = getFirestore(app, DATABASE_ID);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

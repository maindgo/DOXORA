import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export const isFirebaseConfigured = Boolean(
  firebaseConfig?.projectId &&
    firebaseConfig.projectId !== 'remixed-project-id' &&
    firebaseConfig?.apiKey,
);

let app: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;
let storageInstance: FirebaseStorage | null = null;
let persistenceReadyPromise: Promise<void> = Promise.resolve();

if (isFirebaseConfigured) {
  app = initializeApp(firebaseConfig);
  dbInstance = firebaseConfig.firestoreDatabaseId
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app);
  authInstance = getAuth(app);
  persistenceReadyPromise = setPersistence(authInstance, browserLocalPersistence)
    .catch(() => setPersistence(authInstance!, browserSessionPersistence))
    .catch(() => setPersistence(authInstance!, inMemoryPersistence))
    .catch(() => undefined);
  if (firebaseConfig.storageBucket) {
    storageInstance = getStorage(app);
    storageInstance.maxUploadRetryTime = 8000;
    storageInstance.maxOperationRetryTime = 8000;
  }
}

export const db = dbInstance as Firestore;
export const auth = authInstance as Auth;
export const storage = storageInstance;
export const authPersistenceReady = persistenceReadyPromise;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function formatFriendlyAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const raw = err instanceof Error ? err.message : String(err || '');
  const combined = `${code} ${raw}`.toLowerCase();

  if (combined.includes('popup-closed-by-user') || combined.includes('cancelled-popup-request')) {
    return 'Sign-in was canceled before completion. Please try again.';
  }
  if (combined.includes('popup-blocked')) {
    return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
  }
  if (combined.includes('operation-not-supported-in-this-environment')) {
    return 'This in-app browser restricts Google sign-in popups. Open DOXORA in Chrome or Safari, or continue with Email or Guest Mode.';
  }
  if (combined.includes('network-request-failed') || combined.includes('failed to fetch')) {
    return 'Unable to connect right now. Please check your internet connection and try again.';
  }
  if (combined.includes('operation-not-allowed') || combined.includes('admin-restricted-operation')) {
    return 'This sign-in method is not enabled in Firebase Authentication yet. You can continue with Google Sign-In or Guest Mode.';
  }
  if (combined.includes('unauthorized-domain')) {
    return 'This domain is not authorized for Firebase sign-in. Contact support or use Guest Mode.';
  }
  if (combined.includes('invalid-credential') || combined.includes('wrong-password') || combined.includes('user-not-found')) {
    return 'Incorrect email or password. Please verify your credentials and try again.';
  }
  if (combined.includes('email-already-in-use')) {
    return 'An account with this email already exists. Sign in instead or use Google Sign-In.';
  }
  if (combined.includes('weak-password')) {
    return 'Please choose a stronger password with at least 6 characters.';
  }
  if (combined.includes('invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (combined.includes('too-many-requests')) {
    return 'Too many sign-in attempts. Please wait a moment before trying again.';
  }
  if (combined.includes('user-disabled')) {
    return 'This account has been disabled. Contact support.maindgo@gmail.com for assistance.';
  }
  if (combined.includes('requires-recent-login')) {
    return 'For your security, please sign out and sign back in before completing this action.';
  }
  if (raw.startsWith('Firebase:')) {
    return 'Unable to complete authentication right now. Please try again or use Guest Mode.';
  }
  return raw || 'Authentication could not be completed. Please try again.';
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = authInstance?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;

export async function testFirestoreConnection(): Promise<{ ok: boolean; message?: string }> {
  if (!isFirebaseConfigured || !dbInstance) {
    return {
      ok: false,
      message: 'Firebase configuration is missing or still using placeholder values.',
    };
  }
  if (connectionTested) return { ok: true };
  connectionTested = true;
  try {
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
      return {
        ok: false,
        message: 'Unable to reach Firestore (client is offline). Verify your network and Firebase configuration.',
      };
    }
    return { ok: true };
  }
}

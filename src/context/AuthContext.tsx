import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, ref } from 'firebase/storage';
import { apiGetJson, resolveApiUrl, setGuestTokenGetter, setGuestTokenRefresher } from '../lib/apiClient';
import {
  auth,
  authPersistenceReady,
  db,
  formatFriendlyAuthError,
  googleProvider,
  handleFirestoreError,
  isFirebaseConfigured,
  OperationType,
  storage,
  testFirestoreConnection,
} from '../lib/firebase';
import {
  DEFAULT_ANNOUNCEMENT_TEXT,
  DEFAULT_APP_UPDATE_MESSAGE,
  DEFAULT_APP_UPDATE_TITLE,
  DEFAULT_APP_UPDATE_VERSION,
  DEFAULT_MAINTENANCE_MESSAGE,
  DEFAULT_MAINTENANCE_SCHEDULE,
  DEFAULT_MAINTENANCE_UPDATE_ITEMS,
  PLAN_CONFIGS,
  PRIMARY_ADMIN_EMAIL,
  type ActivityActionType,
  type ActivityLog,
  type DocumentRecord,
  type FolderRecord,
  type PlanTierId,
  type PlatformConfig,
  type PublicNotice,
  type SavedArtifact,
  type SavedArtifactKind,
  type UserNotification,
  type UserProfile,
  createSafeId,
} from '../types/doxora';

const GUEST_STORAGE_KEY = 'doxora_guest_session_v1';

interface GuestSessionState {
  guestId: string;
  guestToken: string;
  expiresAt: number;
  profile: UserProfile;
  documents: DocumentRecord[];
  folders: FolderRecord[];
  activities: ActivityLog[];
  drafts: SavedArtifact[];
}

export interface AccountRestrictionState {
  blocked: boolean;
  kind: 'none' | 'deactivated' | 'temporary_block' | 'permanently_blocked';
  reason: string;
  restrictedUntilMs: number;
  hasWarning: boolean;
  warningMessage: string;
}

const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  id: 'platformConfig',
  maintenanceMode: false,
  maintenanceMessage: DEFAULT_MAINTENANCE_MESSAGE,
  maintenanceSchedule: DEFAULT_MAINTENANCE_SCHEDULE,
  maintenanceUpdateItems: DEFAULT_MAINTENANCE_UPDATE_ITEMS,
  announcementEnabled: true,
  announcementText: DEFAULT_ANNOUNCEMENT_TEXT,
  phase2Visible: true,
  appUpdateEnabled: false,
  appUpdateAutoDetect: true,
  appUpdateVersion: DEFAULT_APP_UPDATE_VERSION,
  appUpdateTitle: DEFAULT_APP_UPDATE_TITLE,
  appUpdateMessage: DEFAULT_APP_UPDATE_MESSAGE,
  appUpdateUrl: '',
  appUpdateForce: false,
  appUpdateNonce: '',
  updatedByUid: '',
  updatedAt: null,
};

function loadPersistedGuestSession(): GuestSessionState | null {
  try {
    const raw =
      window.localStorage.getItem(GUEST_STORAGE_KEY) ||
      window.sessionStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GuestSessionState;
    if (!parsed?.guestId || !parsed?.guestToken || !parsed?.profile) return null;
    // Ephemeral blob: URLs created in a prior tab cannot resolve after reload
    const cleanedDocs = Array.isArray(parsed.documents)
      ? parsed.documents.map((d) => ({
          ...d,
          downloadUrl:
            typeof d.downloadUrl === 'string' && d.downloadUrl.startsWith('blob:')
              ? ''
              : d.downloadUrl || '',
        }))
      : [];
    return {
      ...parsed,
      documents: cleanedDocs,
      folders: Array.isArray(parsed.folders) ? parsed.folders : [],
      activities: Array.isArray(parsed.activities) ? parsed.activities : [],
      drafts: Array.isArray(parsed.drafts) ? parsed.drafts : [],
    };
  } catch {
    return null;
  }
}

function savePersistedGuestSession(session: GuestSessionState | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(GUEST_STORAGE_KEY);
      window.sessionStorage.removeItem(GUEST_STORAGE_KEY);
      return;
    }
    // Strip ephemeral blob: URLs and cap total JSON size so localStorage quota is never exceeded
    const sanitizeDocs = (maxTextPerDoc: number) =>
      session.documents.map((d) => ({
        ...d,
        downloadUrl: d.downloadUrl.startsWith('blob:') ? '' : d.downloadUrl,
        extractedText:
          d.extractedText.length > maxTextPerDoc
            ? d.extractedText.slice(0, maxTextPerDoc)
            : d.extractedText,
      }));

    let payload: GuestSessionState = {
      ...session,
      documents: sanitizeDocs(180000),
    };
    let serialized = JSON.stringify(payload);
    if (serialized.length > 2_400_000) {
      payload = { ...session, documents: sanitizeDocs(40000) };
      serialized = JSON.stringify(payload);
    }
    if (serialized.length > 2_400_000) {
      payload = { ...session, documents: sanitizeDocs(4000), drafts: session.drafts.slice(0, 10) };
      serialized = JSON.stringify(payload);
    }

    try {
      window.localStorage.setItem(GUEST_STORAGE_KEY, serialized);
    } catch {
      window.sessionStorage.setItem(GUEST_STORAGE_KEY, serialized);
    }
  } catch {
    // ignore quota/storage errors in restricted contexts
  }
}

interface AuthContextValue {
  firebaseUser: User | null;
  isGuest: boolean;
  isAdmin: boolean;
  adminVerified: boolean;
  profile: UserProfile | null;
  documents: DocumentRecord[];
  folders: FolderRecord[];
  activities: ActivityLog[];
  drafts: SavedArtifact[];
  notifications: UserNotification[];
  publicNotices: PublicNotice[];
  unreadNotificationCount: number;
  platformConfig: PlatformConfig;
  accountRestriction: AccountRestrictionState;
  loading: boolean;
  authReady: boolean;
  configStatus: {
    firebaseConfigured: boolean;
    geminiConfigured: boolean;
    firestoreConnected: boolean;
    firestoreMessage?: string;
  };
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<void>;
  enterGuestMode: () => Promise<void>;
  logout: () => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  logActivity: (
    actionType: ActivityActionType,
    title: string,
    documentId?: string,
    documentName?: string,
    details?: string,
  ) => Promise<void>;
  incrementAiUsage: () => Promise<void>;
  updateUserProfileSettings: (updates: {
    displayName?: string;
    themePreference?: 'light' | 'dark' | 'system';
    plan?: PlanTierId;
  }) => Promise<void>;
  addDocumentRecord: (record: Omit<DocumentRecord, 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateDocumentRecord: (
    docId: string,
    updates: Partial<
      Pick<
        DocumentRecord,
        | 'name'
        | 'isFavorite'
        | 'folderId'
        | 'tags'
        | 'processingStatus'
        | 'documentCategory'
        | 'processingError'
        | 'linkedTransactionId'
        | 'confidenceScore'
        | 'duplicateOfDocId'
        | 'docHash'
      >
    >,
  ) => Promise<void>;
  deleteDocumentRecord: (docItem: DocumentRecord) => Promise<void>;
  createFolderRecord: (name: string, color: string) => Promise<void>;
  deleteFolderRecord: (folderId: string) => Promise<void>;
  saveDraftRecord: (input: {
    kind: SavedArtifactKind;
    title: string;
    category: string;
    sourceDocumentId: string;
    content: string;
  }) => Promise<string>;
  updateDraftRecord: (
    draftId: string,
    updates: {
      title: string;
      category: string;
      content: string;
    },
  ) => Promise<void>;
  deleteDraftRecord: (draftId: string) => Promise<void>;
  deleteActivityRecord: (activityId: string) => Promise<void>;
  clearAllActivities: () => Promise<void>;
  deleteAccountCompletely: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function buildDefaultGuestSession(
  guestId: string,
  guestToken: string,
  expiresAt: number,
): GuestSessionState {
  const now = new Date();
  return {
    guestId,
    guestToken,
    expiresAt,
    profile: {
      uid: guestId,
      email: 'Guest Session (Local)',
      displayName: 'Guest User',
      plan: 'free',
      storageUsedBytes: 0,
      storageLimitBytes: PLAN_CONFIGS.free.storageLimitBytes,
      aiRequestsUsed: 0,
      aiRequestsLimit: 40,
      themePreference: 'light',
      accountStatus: 'active',
      createdAt: now,
      updatedAt: now,
    },
    documents: [],
    folders: [],
    activities: [],
    drafts: [],
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const initialGuest = useMemo(() => loadPersistedGuestSession(), []);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [guestSession, setGuestSession] = useState<GuestSessionState | null>(initialGuest);
  const guestTokenRef = useRef<string | null>(initialGuest?.guestToken ?? null);
  const inFlightGuestRefreshRef = useRef<Promise<string | null> | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [activities, setActivities] = useState<ActivityLog[]>([]);
  const [drafts, setDrafts] = useState<SavedArtifact[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [publicNotices, setPublicNotices] = useState<PublicNotice[]>([]);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [adminVerified, setAdminVerified] = useState(false);

  const [loading, setLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [configStatus, setConfigStatus] = useState({
    firebaseConfigured: isFirebaseConfigured,
    geminiConfigured: true,
    firestoreConnected: true,
    firestoreMessage: undefined as string | undefined,
  });

  // Sync guest session to browser storage on changes
  useEffect(() => {
    guestTokenRef.current = guestSession?.guestToken ?? null;
    savePersistedGuestSession(guestSession);
  }, [guestSession]);

  const requestGuestSessionFromServer = useCallback(async (): Promise<
    | { kind: 'ok'; guestToken: string; guestId: string; expiresAt: number }
    | { kind: 'maintenance'; error: string }
    | { kind: 'unavailable' }
  > => {
    const fetchWithTimeout = async (method: 'GET' | 'POST'): Promise<Response> => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 12000);
      try {
        return await fetch(resolveApiUrl(`/api/auth/guest?t=${Date.now()}`), {
          method,
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timer);
      }
    };

    for (const method of ['GET', 'POST'] as const) {
      try {
        const res = await fetchWithTimeout(method);
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (!contentType.includes('application/json') && res.status !== 503) {
          continue;
        }
        const data = (await res.json().catch(() => ({}))) as {
          guestToken?: string;
          guestId?: string;
          expiresAt?: number;
          error?: string;
          code?: string;
        };
        if (res.status === 503 && data.code === 'MAINTENANCE_MODE') {
          setPlatformConfig((prev) => ({ ...prev, maintenanceMode: true }));
          return {
            kind: 'maintenance',
            error:
              data.error ||
              'DOXORA is currently undergoing scheduled maintenance. Please try again later.',
          };
        }
        if (res.ok && data.guestToken && data.guestId) {
          return {
            kind: 'ok',
            guestToken: data.guestToken,
            guestId: data.guestId,
            expiresAt: data.expiresAt || Date.now() + 24 * 60 * 60 * 1000,
          };
        }
      } catch {
        // try next method / fallback
      }
    }
    return { kind: 'unavailable' };
  }, []);

  const refreshGuestSessionToken = useCallback(async (): Promise<string | null> => {
    if (inFlightGuestRefreshRef.current) {
      return inFlightGuestRefreshRef.current;
    }
    const promise = (async () => {
      const result = await requestGuestSessionFromServer();
      if (result.kind !== 'ok') return null;
      guestTokenRef.current = result.guestToken;
      setGuestSession((prev) =>
        prev
          ? {
              ...prev,
              guestToken: result.guestToken,
              expiresAt: result.expiresAt,
            }
          : buildDefaultGuestSession(result.guestId, result.guestToken, result.expiresAt),
      );
      return result.guestToken;
    })();
    inFlightGuestRefreshRef.current = promise;
    try {
      return await promise;
    } finally {
      inFlightGuestRefreshRef.current = null;
    }
  }, [requestGuestSessionFromServer]);

  useEffect(() => {
    setGuestTokenGetter(() => guestTokenRef.current);
    setGuestTokenRefresher(refreshGuestSessionToken);
    return () => {
      setGuestTokenGetter(null);
      setGuestTokenRefresher(null);
    };
  }, [refreshGuestSessionToken]);

  // Proactively refresh expired or local-fallback guest tokens whenever active
  useEffect(() => {
    if (
      guestSession &&
      (guestSession.guestToken.startsWith('local_guest_') ||
        guestSession.expiresAt <= Date.now() + 60_000) &&
      !platformConfig.maintenanceMode
    ) {
      void refreshGuestSessionToken();
    }
  }, [guestSession, platformConfig.maintenanceMode, refreshGuestSessionToken]);

  // Initial health & platform status check
  useEffect(() => {
    void (async () => {
      try {
        const [healthRes, platformRes, fbTest] = await Promise.all([
          fetch(resolveApiUrl('/api/health'), { cache: 'no-store' })
            .then((r) => r.json())
            .catch(() => ({ geminiConfigured: false, firebaseConfigured: isFirebaseConfigured })),
          fetch(resolveApiUrl('/api/platform-status'), { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          testFirestoreConnection(),
        ]);
        setConfigStatus({
          firebaseConfigured: Boolean(healthRes.firebaseConfigured ?? isFirebaseConfigured),
          geminiConfigured: Boolean(healthRes.geminiConfigured),
          firestoreConnected: fbTest.ok,
          firestoreMessage: fbTest.message,
        });
        if (platformRes) {
          setPlatformConfig((prev) => ({
            ...prev,
            ...platformRes,
            id: 'platformConfig',
          }));
        }
      } catch {
        // ignore startup check failures
      }
    })();
  }, []);

  // Subscribe to global non-PII platformConfig in Firestore
  useEffect(() => {
    if (!isFirebaseConfigured || !db) return;
    const unsubConfig = onSnapshot(
      doc(db, 'system', 'platformConfig'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as PlatformConfig;
          setPlatformConfig({
            ...DEFAULT_PLATFORM_CONFIG,
            ...data,
            id: 'platformConfig',
          });
        }
      },
      () => {
        // Ignore read error if offline; /api/platform-status provides fallback
      },
    );
    return () => unsubConfig();
  }, []);

  // Firebase Auth initialization & persistence
  useEffect(() => {
    let active = true;
    let unsub: (() => void) | undefined;
    const readyFallbackTimer = window.setTimeout(() => {
      if (active) {
        setAuthReady(true);
        setLoading(false);
      }
    }, 6000);

    void (async () => {
      if (!isFirebaseConfigured || !auth) {
        if (active) {
          setLoading(false);
          setAuthReady(true);
        }
        return;
      }

      try {
        await authPersistenceReady;
      } catch {
        // continue with default persistence if blocked
      }
      if (!active) return;

      unsub = onAuthStateChanged(auth, async (user) => {
        if (!active) return;
        setFirebaseUser(user);

        if (!user) {
          setAdminVerified(false);
          if (!guestTokenRef.current) {
            setProfile(null);
            setDocuments([]);
            setFolders([]);
            setActivities([]);
            setDrafts([]);
            setNotifications([]);
            setPublicNotices([]);
          }
          setAuthReady(true);
          setLoading(false);
          return;
        }

        // If Firebase Anonymous user is signed in, reconcile with Guest Mode cleanly
        if (user.isAnonymous) {
          setAdminVerified(false);
          if (!guestTokenRef.current) {
            const result = await requestGuestSessionFromServer();
            if (!active) return;
            if (result.kind !== 'maintenance') {
              const expiresAt =
                result.kind === 'ok' ? result.expiresAt : Date.now() + 24 * 60 * 60 * 1000;
              const guestId =
                result.kind === 'ok' ? result.guestId : createSafeId('guest_local');
              const guestToken =
                result.kind === 'ok' ? result.guestToken : `local_guest_${guestId}`;
              guestTokenRef.current = guestToken;
              const nextSession = buildDefaultGuestSession(guestId, guestToken, expiresAt);
              savePersistedGuestSession(nextSession);
              setGuestSession(nextSession);
            }
          }
          setAuthReady(true);
          setLoading(false);
          return;
        }

        // Signed-in non-anonymous user: if unverified email, don't clear active guest session automatically unless verified
        if (!user.emailVerified) {
          setAdminVerified(false);
          setAuthReady(true);
          setLoading(false);
          return;
        }

        // Verified Firebase user: exit guest mode cleanly
        guestTokenRef.current = null;
        setGuestSession(null);

        const isPrimaryAdminEmail =
          (user.email || '').toLowerCase() === PRIMARY_ADMIN_EMAIL && user.emailVerified;

        // Server-side admin check
        let serverAdminOk = false;
        try {
          const adminRes = await apiGetJson<{ isAdmin: boolean }>('/api/admin/session');
          serverAdminOk = Boolean(adminRes?.isAdmin);
        } catch {
          serverAdminOk = false;
        }
        if (active) {
          setAdminVerified(serverAdminOk);
        }

        try {
          const userRef = doc(db, 'users', user.uid);
          const snap = await getDoc(userRef);
          if (!snap.exists()) {
            const freePlan = PLAN_CONFIGS.free;
            const newProfile = {
              uid: user.uid,
              email: user.email || '',
              displayName: (
                user.displayName ||
                user.email?.split('@')[0] ||
                'DOXORA User'
              ).slice(0, 120),
              photoURL: user.photoURL || '',
              plan: 'free' as PlanTierId,
              storageUsedBytes: 0,
              storageLimitBytes: freePlan.storageLimitBytes,
              aiRequestsUsed: 0,
              aiRequestsLimit: freePlan.aiRequestsLimit,
              themePreference: 'light' as const,
              accountStatus: 'active' as const,
              isDeactivated: false,
              lastActiveAt: serverTimestamp(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            await setDoc(userRef, newProfile);
          } else {
            // Update lastActiveAt gently when allowed
            try {
              await updateDoc(userRef, {
                lastActiveAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } catch {
              // ignore if restricted or in maintenance
            }
          }

          if (isPrimaryAdminEmail || serverAdminOk) {
            try {
              const adminDocRef = doc(db, 'admins', user.uid);
              const adminSnap = await getDoc(adminDocRef);
              if (!adminSnap.exists()) {
                await setDoc(adminDocRef, {
                  uid: user.uid,
                  email: user.email || PRIMARY_ADMIN_EMAIL,
                  role: 'super_admin',
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
              const configRef = doc(db, 'system', 'platformConfig');
              const configSnap = await getDoc(configRef);
              if (!configSnap.exists()) {
                await setDoc(configRef, {
                  id: 'platformConfig',
                  maintenanceMode: false,
                  maintenanceMessage: DEFAULT_MAINTENANCE_MESSAGE,
                  maintenanceSchedule: DEFAULT_MAINTENANCE_SCHEDULE,
                  maintenanceUpdateItems: DEFAULT_MAINTENANCE_UPDATE_ITEMS,
                  announcementEnabled: true,
                  announcementText: DEFAULT_ANNOUNCEMENT_TEXT,
                  phase2Visible: true,
                  appUpdateEnabled: false,
                  appUpdateAutoDetect: true,
                  appUpdateVersion: DEFAULT_APP_UPDATE_VERSION,
                  appUpdateTitle: DEFAULT_APP_UPDATE_TITLE,
                  appUpdateMessage: DEFAULT_APP_UPDATE_MESSAGE,
                  appUpdateUrl: '',
                  appUpdateForce: false,
                  appUpdateNonce: '',
                  updatedByUid: user.uid,
                  updatedAt: serverTimestamp(),
                });
              }
              await updateDoc(userRef, {
                role: 'admin',
                updatedAt: serverTimestamp(),
              });
              if (active) setAdminVerified(true);
            } catch {
              // ignore bootstrap error if offline
            }
          }
        } catch (err) {
          console.error('Auth profile initialization error:', err);
        } finally {
          if (active) {
            setAuthReady(true);
            setLoading(false);
          }
        }
      });
    })();

    return () => {
      active = false;
      window.clearTimeout(readyFallbackTimer);
      unsub?.();
    };
  }, []);

  // Subscribe to user's Firestore collections when signed in via verified Firebase Auth
  useEffect(() => {
    if (
      !isFirebaseConfigured ||
      !db ||
      !firebaseUser ||
      firebaseUser.isAnonymous ||
      !firebaseUser.emailVerified
    ) {
      return;
    }

    const uid = firebaseUser.uid;
    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        }
      },
      (err) => console.error(`Firestore profile listener error (users/${uid}):`, err),
    );

    const docsQuery = query(collection(db, 'users', uid, 'documents'), where('ownerId', '==', uid));
    const unsubDocs = onSnapshot(
      docsQuery,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as DocumentRecord);
        rows.sort((a, b) => {
          const ta = (a.updatedAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.updatedAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setDocuments(rows);
      },
      (err) => console.error(`Firestore documents listener error (users/${uid}/documents):`, err),
    );

    const foldersQuery = query(collection(db, 'users', uid, 'folders'), where('ownerId', '==', uid));
    const unsubFolders = onSnapshot(
      foldersQuery,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as FolderRecord);
        rows.sort((a, b) => a.name.localeCompare(b.name));
        setFolders(rows);
      },
      (err) => console.error(`Firestore folders listener error (users/${uid}/folders):`, err),
    );

    const actsQuery = query(collection(db, 'users', uid, 'activities'), where('ownerId', '==', uid));
    const unsubActs = onSnapshot(
      actsQuery,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as ActivityLog);
        rows.sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setActivities(rows);
      },
      (err) => console.error(`Firestore activities listener error (users/${uid}/activities):`, err),
    );

    const draftsQuery = query(collection(db, 'users', uid, 'drafts'), where('ownerId', '==', uid));
    const unsubDrafts = onSnapshot(
      draftsQuery,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as SavedArtifact);
        rows.sort((a, b) => {
          const ta = (a.updatedAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.updatedAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setDrafts(rows);
      },
      (err) => console.error(`Firestore drafts listener error (users/${uid}/drafts):`, err),
    );

    const notifQuery = query(
      collection(db, 'users', uid, 'notifications'),
      where('recipientUid', '==', uid),
    );
    const unsubNotifs = onSnapshot(
      notifQuery,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as UserNotification);
        rows.sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setNotifications(rows);
      },
      () => {
        // ignore if notifications subcollection not yet queried
      },
    );

    const noticesQuery = query(collection(db, 'publicNotices'), where('active', '==', true));
    const unsubNotices = onSnapshot(
      noticesQuery,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as PublicNotice);
        rows.sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setPublicNotices(rows);
      },
      () => {
        // ignore public notices error
      },
    );

    return () => {
      unsubProfile();
      unsubDocs();
      unsubFolders();
      unsubActs();
      unsubDrafts();
      unsubNotifs();
      unsubNotices();
    };
  }, [firebaseUser]);

  const isGuest = Boolean(
    (guestSession && (!firebaseUser || firebaseUser.isAnonymous || !firebaseUser.emailVerified)) ||
      firebaseUser?.isAnonymous,
  );
  const isAdmin = Boolean(
    !isGuest &&
      firebaseUser?.emailVerified &&
      adminVerified &&
      ((firebaseUser.email || '').toLowerCase() === PRIMARY_ADMIN_EMAIL || profile?.role === 'admin'),
  );

  const activeProfile = isGuest ? guestSession?.profile ?? null : profile;
  const activeDocuments = isGuest ? guestSession?.documents ?? [] : documents;
  const activeFolders = isGuest ? guestSession?.folders ?? [] : folders;
  const activeActivities = isGuest ? guestSession?.activities ?? [] : activities;
  const activeDrafts = isGuest ? guestSession?.drafts ?? [] : drafts;

  const accountRestriction: AccountRestrictionState = useMemo(() => {
    if (isGuest || isAdmin || !profile) {
      return {
        blocked: false,
        kind: 'none',
        reason: '',
        restrictedUntilMs: 0,
        hasWarning: false,
        warningMessage: '',
      };
    }

    const latestWarning = notifications.find((n) => n.category === 'warning' && !n.isRead);
    const hasWarning =
      profile.accountStatus === 'warning_issued' || Boolean(latestWarning);
    const warningMessage =
      latestWarning?.body ||
      (profile.accountStatus === 'warning_issued' ? profile.moderationReason || '' : '');

    if (profile.isDeactivated) {
      return {
        blocked: true,
        kind: 'deactivated',
        reason:
          profile.moderationReason ||
          'Your account has been deactivated by an administrator.',
        restrictedUntilMs: 0,
        hasWarning,
        warningMessage,
      };
    }

    if (profile.accountStatus === 'permanently_blocked') {
      return {
        blocked: true,
        kind: 'permanently_blocked',
        reason:
          profile.moderationReason ||
          'Your account has been permanently blocked after administrative review.',
        restrictedUntilMs: 0,
        hasWarning,
        warningMessage,
      };
    }

    if (
      profile.accountStatus === 'temporary_block' &&
      (profile.restrictedUntilMs ?? 0) > Date.now()
    ) {
      return {
        blocked: true,
        kind: 'temporary_block',
        reason:
          profile.moderationReason ||
          'Your account is temporarily restricted pending review.',
        restrictedUntilMs: profile.restrictedUntilMs ?? 0,
        hasWarning,
        warningMessage,
      };
    }

    return {
      blocked: false,
      kind: 'none',
      reason: '',
      restrictedUntilMs: 0,
      hasWarning,
      warningMessage,
    };
  }, [isAdmin, isGuest, notifications, profile]);

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );

  const signInWithGoogle = async () => {
    if (!auth) throw new Error('Cloud sign-in is not configured yet. Use Guest Mode instead.');
    try {
      await authPersistenceReady;
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      throw new Error(formatFriendlyAuthError(err));
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    if (!auth) throw new Error('Cloud sign-in is not configured yet. Use Guest Mode instead.');
    try {
      await authPersistenceReady;
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (!cred.user.emailVerified) {
        await sendEmailVerification(cred.user);
        throw new Error(
          'A verification link was sent to your email. Please verify your email address before signing in.',
        );
      }
    } catch (err) {
      throw new Error(formatFriendlyAuthError(err));
    }
  };

  const signUpWithEmail = async (name: string, email: string, password: string) => {
    if (!auth) throw new Error('Account registration is not configured yet. Use Guest Mode instead.');
    try {
      await authPersistenceReady;
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (name.trim()) {
        await updateProfile(cred.user, { displayName: name.trim().slice(0, 120) });
      }
      await sendEmailVerification(cred.user);
      throw new Error(
        'Account created. A verification link was sent to your email—verify it, then sign in.',
      );
    } catch (err) {
      throw new Error(formatFriendlyAuthError(err));
    }
  };

  const enterGuestMode = async () => {
    const result = await requestGuestSessionFromServer();
    if (result.kind === 'maintenance') {
      throw new Error(result.error);
    }

    const expiresAt =
      result.kind === 'ok' ? result.expiresAt : Date.now() + 24 * 60 * 60 * 1000;
    const guestId =
      result.kind === 'ok' ? result.guestId : createSafeId('guest_local');
    const guestToken =
      result.kind === 'ok' ? result.guestToken : `local_guest_${guestId}`;

    // Set guestTokenRef & clear local firebaseUser before signing out so Guest Mode activates immediately
    guestTokenRef.current = guestToken;
    setFirebaseUser(null);
    setAdminVerified(false);

    if (auth?.currentUser) {
      try {
        await Promise.race([
          signOut(auth),
          new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
        ]);
      } catch {
        // ignore sign-out error
      }
    }

    const nextSession = buildDefaultGuestSession(guestId, guestToken, expiresAt);
    savePersistedGuestSession(nextSession);
    setGuestSession(nextSession);
  };

  const logout = async () => {
    guestTokenRef.current = null;
    savePersistedGuestSession(null);
    setGuestSession(null);
    setAdminVerified(false);
    if (auth && firebaseUser) {
      try {
        await signOut(auth);
      } catch {
        // ignore signOut failure
      }
    }
  };

  const markNotificationRead = async (notificationId: string) => {
    if (!firebaseUser || !db || isGuest) return;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid, 'notifications', notificationId), {
        isRead: true,
        readAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `users/${firebaseUser.uid}/notifications/${notificationId}`,
      );
    }
  };

  const logActivity = async (
    actionType: ActivityActionType,
    title: string,
    documentId = '',
    documentName = '',
    details = '',
  ) => {
    const id = createSafeId('act');
    if (isGuest) {
      setGuestSession((prev) =>
        prev
          ? {
              ...prev,
              activities: [
                {
                  id,
                  ownerId: prev.guestId,
                  actionType,
                  title: title.slice(0, 200),
                  documentId: documentId.slice(0, 128),
                  documentName: documentName.slice(0, 255),
                  details: details.slice(0, 1000),
                  createdAt: new Date(),
                },
                ...prev.activities,
              ],
            }
          : prev,
      );
      return;
    }

    if (!firebaseUser || !db) return;
    const path = `users/${firebaseUser.uid}/activities/${id}`;
    try {
      await setDoc(doc(db, 'users', firebaseUser.uid, 'activities', id), {
        id,
        ownerId: firebaseUser.uid,
        actionType,
        title: title.slice(0, 200),
        documentId: documentId.slice(0, 128),
        documentName: documentName.slice(0, 255),
        details: details.slice(0, 1000),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const incrementAiUsage = async () => {
    if (isGuest) {
      setGuestSession((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                aiRequestsUsed: prev.profile.aiRequestsUsed + 1,
                updatedAt: new Date(),
              },
            }
          : prev,
      );
      return;
    }

    if (!firebaseUser || !db || !profile) return;
    const path = `users/${firebaseUser.uid}`;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        aiRequestsUsed: (profile.aiRequestsUsed || 0) + 1,
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const updateUserProfileSettings = async (updates: {
    displayName?: string;
    themePreference?: 'light' | 'dark' | 'system';
    plan?: PlanTierId;
  }) => {
    if (updates.plan && updates.plan !== 'free') {
      throw new Error('Paid VIP plans are currently under progress and cannot be activated yet.');
    }
    if (isGuest) {
      setGuestSession((prev) => {
        if (!prev) return prev;
        const nextPlan = updates.plan === 'free' ? PLAN_CONFIGS.free : null;
        return {
          ...prev,
          profile: {
            ...prev.profile,
            displayName:
              updates.displayName !== undefined
                ? updates.displayName.trim().slice(0, 120) || 'Guest User'
                : prev.profile.displayName,
            themePreference: updates.themePreference ?? prev.profile.themePreference,
            plan: nextPlan ? nextPlan.id : prev.profile.plan,
            storageLimitBytes: nextPlan ? nextPlan.storageLimitBytes : prev.profile.storageLimitBytes,
            aiRequestsLimit: nextPlan ? nextPlan.aiRequestsLimit : prev.profile.aiRequestsLimit,
            updatedAt: new Date(),
          },
        };
      });
      return;
    }

    if (!firebaseUser || !db) return;
    const path = `users/${firebaseUser.uid}`;
    try {
      if (updates.plan === 'free') {
        const nextPlan = PLAN_CONFIGS.free;
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          plan: nextPlan.id,
          storageLimitBytes: nextPlan.storageLimitBytes,
          aiRequestsLimit: nextPlan.aiRequestsLimit,
          updatedAt: serverTimestamp(),
        });
      }
      if (updates.displayName !== undefined || updates.themePreference !== undefined) {
        const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (updates.displayName !== undefined) {
          payload.displayName = updates.displayName.trim().slice(0, 120) || 'DOXORA User';
        }
        if (updates.themePreference !== undefined) {
          payload.themePreference = updates.themePreference;
        }
        await updateDoc(doc(db, 'users', firebaseUser.uid), payload);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const addDocumentRecord = async (
    record: Omit<DocumentRecord, 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => {
    if (isGuest) {
      const now = new Date();
      setGuestSession((prev) =>
        prev
          ? {
              ...prev,
              documents: [
                {
                  ...record,
                  ownerId: prev.guestId,
                  createdAt: now,
                  updatedAt: now,
                },
                ...prev.documents,
              ],
              profile: {
                ...prev.profile,
                storageUsedBytes: prev.profile.storageUsedBytes + record.sizeBytes,
                updatedAt: now,
              },
            }
          : prev,
      );
      return;
    }

    if (!firebaseUser || !db) return;
    const docPath = `users/${firebaseUser.uid}/documents/${record.id}`;
    try {
      await setDoc(doc(db, 'users', firebaseUser.uid, 'documents', record.id), {
        ...record,
        ownerId: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      void updateDoc(doc(db, 'users', firebaseUser.uid), {
        storageUsedBytes: increment(record.sizeBytes),
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, docPath);
    }
  };

  const updateDocumentRecord = async (
    docId: string,
    updates: Partial<
      Pick<
        DocumentRecord,
        | 'name'
        | 'isFavorite'
        | 'folderId'
        | 'tags'
        | 'processingStatus'
        | 'documentCategory'
        | 'processingError'
        | 'linkedTransactionId'
        | 'confidenceScore'
        | 'duplicateOfDocId'
        | 'docHash'
      >
    >,
  ) => {
    if (isGuest) {
      setGuestSession((prev) =>
        prev
          ? {
              ...prev,
              documents: prev.documents.map((d) =>
                d.id === docId ? { ...d, ...updates, updatedAt: new Date() } : d,
              ),
            }
          : prev,
      );
      return;
    }

    if (!firebaseUser || !db) return;
    const path = `users/${firebaseUser.uid}/documents/${docId}`;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid, 'documents', docId), {
        ...updates,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const deleteDocumentRecord = async (docItem: DocumentRecord) => {
    if (isGuest) {
      setGuestSession((prev) =>
        prev
          ? {
              ...prev,
              documents: prev.documents.filter((d) => d.id !== docItem.id),
              profile: {
                ...prev.profile,
                storageUsedBytes: Math.max(0, prev.profile.storageUsedBytes - docItem.sizeBytes),
                updatedAt: new Date(),
              },
            }
          : prev,
      );
      return;
    }

    if (!firebaseUser || !db) return;
    const path = `users/${firebaseUser.uid}/documents/${docItem.id}`;
    try {
      if (docItem.storageProvider === 'firebase_storage' && docItem.storagePath && storage) {
        try {
          await deleteObject(ref(storage, docItem.storagePath));
        } catch {
          // ignore if missing
        }
      }
      await deleteDoc(doc(db, 'users', firebaseUser.uid, 'documents', docItem.id));
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        storageUsedBytes: Math.max(0, (profile?.storageUsedBytes ?? 0) - docItem.sizeBytes),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const createFolderRecord = async (name: string, color: string) => {
    const id = createSafeId('fld');
    if (isGuest) {
      const now = new Date();
      setGuestSession((prev) =>
        prev
          ? {
              ...prev,
              folders: [
                ...prev.folders,
                {
                  id,
                  ownerId: prev.guestId,
                  name: name.slice(0, 80),
                  color,
                  createdAt: now,
                  updatedAt: now,
                },
              ],
            }
          : prev,
      );
      return;
    }

    if (!firebaseUser || !db) return;
    const path = `users/${firebaseUser.uid}/folders/${id}`;
    try {
      await setDoc(doc(db, 'users', firebaseUser.uid, 'folders', id), {
        id,
        ownerId: firebaseUser.uid,
        name: name.slice(0, 80),
        color,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const deleteFolderRecord = async (folderId: string) => {
    if (isGuest) {
      setGuestSession((prev) =>
        prev
          ? {
              ...prev,
              folders: prev.folders.filter((f) => f.id !== folderId),
              documents: prev.documents.map((d) =>
                d.folderId === folderId ? { ...d, folderId: '' } : d,
              ),
            }
          : prev,
      );
      return;
    }

    if (!firebaseUser || !db) return;
    const path = `users/${firebaseUser.uid}/folders/${folderId}`;
    try {
      const docsInFolder = documents.filter((d) => d.folderId === folderId);
      for (const docItem of docsInFolder) {
        await updateDoc(doc(db, 'users', firebaseUser.uid, 'documents', docItem.id), {
          folderId: '',
          updatedAt: serverTimestamp(),
        });
      }
      await deleteDoc(doc(db, 'users', firebaseUser.uid, 'folders', folderId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const saveDraftRecord = async (input: {
    kind: SavedArtifactKind;
    title: string;
    category: string;
    sourceDocumentId: string;
    content: string;
  }): Promise<string> => {
    const id = createSafeId('art');
    if (isGuest) {
      const now = new Date();
      setGuestSession((prev) =>
        prev
          ? {
              ...prev,
              drafts: [
                {
                  id,
                  ownerId: prev.guestId,
                  kind: input.kind,
                  title: input.title.slice(0, 200),
                  category: input.category.slice(0, 80),
                  sourceDocumentId: input.sourceDocumentId,
                  content: input.content.slice(0, 380000),
                  createdAt: now,
                  updatedAt: now,
                },
                ...prev.drafts,
              ],
            }
          : prev,
      );
      return id;
    }

    if (!firebaseUser || !db) return id;
    const path = `users/${firebaseUser.uid}/drafts/${id}`;
    try {
      await setDoc(doc(db, 'users', firebaseUser.uid, 'drafts', id), {
        id,
        ownerId: firebaseUser.uid,
        kind: input.kind,
        title: input.title.slice(0, 200),
        category: input.category.slice(0, 80),
        sourceDocumentId: input.sourceDocumentId,
        content: input.content.slice(0, 380000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
    return id;
  };

  const updateDraftRecord = async (
    draftId: string,
    updates: {
      title: string;
      category: string;
      content: string;
    },
  ) => {
    const cleanTitle = updates.title.slice(0, 200);
    const cleanCategory = updates.category.slice(0, 80);
    const cleanContent = updates.content.slice(0, 380000);
    if (isGuest) {
      const now = new Date();
      setGuestSession((prev) =>
        prev
          ? {
              ...prev,
              drafts: prev.drafts.map((d) =>
                d.id === draftId
                  ? {
                      ...d,
                      title: cleanTitle,
                      category: cleanCategory,
                      content: cleanContent,
                      updatedAt: now,
                    }
                  : d,
              ),
            }
          : prev,
      );
      return;
    }

    if (!firebaseUser || !db) return;
    const path = `users/${firebaseUser.uid}/drafts/${draftId}`;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid, 'drafts', draftId), {
        title: cleanTitle,
        category: cleanCategory,
        content: cleanContent,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const deleteDraftRecord = async (draftId: string) => {
    if (isGuest) {
      setGuestSession((prev) =>
        prev ? { ...prev, drafts: prev.drafts.filter((d) => d.id !== draftId) } : prev,
      );
      return;
    }
    if (!firebaseUser || !db) return;
    try {
      await deleteDoc(doc(db, 'users', firebaseUser.uid, 'drafts', draftId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${firebaseUser.uid}/drafts/${draftId}`);
    }
  };

  const deleteActivityRecord = async (activityId: string) => {
    if (isGuest) {
      setGuestSession((prev) =>
        prev ? { ...prev, activities: prev.activities.filter((a) => a.id !== activityId) } : prev,
      );
      return;
    }
    if (!firebaseUser || !db) return;
    try {
      await deleteDoc(doc(db, 'users', firebaseUser.uid, 'activities', activityId));
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.DELETE,
        `users/${firebaseUser.uid}/activities/${activityId}`,
      );
    }
  };

  const clearAllActivities = async () => {
    if (isGuest) {
      setGuestSession((prev) => (prev ? { ...prev, activities: [] } : prev));
      return;
    }
    if (!firebaseUser || !db) return;
    try {
      const BATCH_LIMIT = 450;
      for (let i = 0; i < activities.length; i += BATCH_LIMIT) {
        const chunk = activities.slice(i, i + BATCH_LIMIT);
        const batch = writeBatch(db);
        chunk.forEach((a) => {
          batch.delete(doc(db, 'users', firebaseUser.uid, 'activities', a.id));
        });
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${firebaseUser.uid}/activities`);
    }
  };

  const deleteAccountCompletely = async () => {
    if (isGuest) {
      await logout();
      return;
    }
    if (!firebaseUser || !db) return;
    const uid = firebaseUser.uid;

    if (storage) {
      for (const docRec of documents) {
        if (docRec.storageProvider === 'firebase_storage' && docRec.storagePath) {
          try {
            await deleteObject(ref(storage, docRec.storagePath));
          } catch {
            // ignore missing storage object
          }
        }
      }
    }

    const subcollections = [
      'documents',
      'folders',
      'activities',
      'drafts',
      'notifications',
      'transactions',
      'invoices',
      'expenses',
      'income',
      'vendors',
      'customers',
      'ledgerEntries',
      'auditLogs',
    ] as const;
    for (const sub of subcollections) {
      const field = sub === 'notifications' ? 'recipientUid' : 'ownerId';
      const q = query(collection(db, 'users', uid, sub), where(field, '==', uid));
      const snap = await getDocs(q);
      const BATCH_LIMIT = 450;
      for (let i = 0; i < snap.docs.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        snap.docs.slice(i, i + BATCH_LIMIT).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }

    await deleteDoc(doc(db, 'users', uid));
    await deleteUser(firebaseUser);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        isGuest,
        isAdmin,
        adminVerified,
        profile: activeProfile,
        documents: activeDocuments,
        folders: activeFolders,
        activities: activeActivities,
        drafts: activeDrafts,
        notifications,
        publicNotices,
        unreadNotificationCount,
        platformConfig,
        accountRestriction,
        loading,
        authReady,
        configStatus,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        enterGuestMode,
        logout,
        markNotificationRead,
        logActivity,
        incrementAiUsage,
        updateUserProfileSettings,
        addDocumentRecord,
        updateDocumentRecord,
        deleteDocumentRecord,
        createFolderRecord,
        deleteFolderRecord,
        saveDraftRecord,
        updateDraftRecord,
        deleteDraftRecord,
        deleteActivityRecord,
        clearAllActivities,
        deleteAccountCompletely,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

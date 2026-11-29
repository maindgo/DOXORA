import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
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
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, ref } from 'firebase/storage';
import { setGuestTokenGetter } from '../lib/apiClient';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isFirebaseConfigured,
  OperationType,
  storage,
  testFirestoreConnection,
} from '../lib/firebase';
import {
  PLAN_CONFIGS,
  type ActivityActionType,
  type ActivityLog,
  type DocumentRecord,
  type FolderRecord,
  type PlanTierId,
  type SavedArtifact,
  type SavedArtifactKind,
  type UserProfile,
  createSafeId,
} from '../types/doxora';

interface GuestSessionState {
  guestId: string;
  guestToken: string;
  profile: UserProfile;
  documents: DocumentRecord[];
  folders: FolderRecord[];
  activities: ActivityLog[];
  drafts: SavedArtifact[];
}

interface AuthContextValue {
  firebaseUser: User | null;
  isGuest: boolean;
  profile: UserProfile | null;
  documents: DocumentRecord[];
  folders: FolderRecord[];
  activities: ActivityLog[];
  drafts: SavedArtifact[];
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
    updates: Partial<Pick<DocumentRecord, 'name' | 'isFavorite' | 'folderId' | 'tags'>>,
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
  }) => Promise<void>;
  deleteDraftRecord: (draftId: string) => Promise<void>;
  deleteActivityRecord: (activityId: string) => Promise<void>;
  clearAllActivities: () => Promise<void>;
  deleteAccountCompletely: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [guestSession, setGuestSession] = useState<GuestSessionState | null>(null);
  const guestTokenRef = useRef<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [activities, setActivities] = useState<ActivityLog[]>([]);
  const [drafts, setDrafts] = useState<SavedArtifact[]>([]);
  const [loading, setLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [configStatus, setConfigStatus] = useState({
    firebaseConfigured: isFirebaseConfigured,
    geminiConfigured: true,
    firestoreConnected: true,
    firestoreMessage: undefined as string | undefined,
  });

  useEffect(() => {
    setGuestTokenGetter(() => guestTokenRef.current);
    return () => setGuestTokenGetter(null);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [healthRes, fbTest] = await Promise.all([
          fetch('/api/health')
            .then((r) => r.json())
            .catch(() => ({ geminiConfigured: false, firebaseConfigured: isFirebaseConfigured })),
          testFirestoreConnection(),
        ]);
        setConfigStatus({
          firebaseConfigured: Boolean(healthRes.firebaseConfigured ?? isFirebaseConfigured),
          geminiConfigured: Boolean(healthRes.geminiConfigured),
          firestoreConnected: fbTest.ok,
          firestoreMessage: fbTest.message,
        });
      } catch {
        // ignore startup check failures
      }
    })();
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      setAuthReady(true);
      return;
    }

    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        if (!guestTokenRef.current) {
          setProfile(null);
          setDocuments([]);
          setFolders([]);
          setActivities([]);
          setDrafts([]);
        }
        setLoading(false);
        return;
      }

      // Leaving guest mode once Firebase user signs in
      guestTokenRef.current = null;
      setGuestSession(null);

      if (!user.emailVerified) {
        setLoading(false);
        return;
      }

      try {
        const userRef = doc(db, 'users', user.uid);
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          const freePlan = PLAN_CONFIGS.free;
          const newProfile = {
            uid: user.uid,
            email: user.email || '',
            displayName: (user.displayName || user.email?.split('@')[0] || 'DOXORA User').slice(0, 120),
            photoURL: user.photoURL || '',
            plan: 'free' as PlanTierId,
            storageUsedBytes: 0,
            storageLimitBytes: freePlan.storageLimitBytes,
            aiRequestsUsed: 0,
            aiRequestsLimit: freePlan.aiRequestsLimit,
            themePreference: 'light' as const,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, newProfile);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      }
      setLoading(false);
    });

    return () => unsub();
  }, []);

  // Subscribe to Firestore when signed in via Firebase
  useEffect(() => {
    if (!isFirebaseConfigured || !db || !firebaseUser || !firebaseUser.emailVerified) {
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
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`),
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
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/documents`),
    );

    const foldersQuery = query(collection(db, 'users', uid, 'folders'), where('ownerId', '==', uid));
    const unsubFolders = onSnapshot(
      foldersQuery,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as FolderRecord);
        rows.sort((a, b) => a.name.localeCompare(b.name));
        setFolders(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/folders`),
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
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/activities`),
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
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/drafts`),
    );

    return () => {
      unsubProfile();
      unsubDocs();
      unsubFolders();
      unsubActs();
      unsubDrafts();
    };
  }, [firebaseUser]);

  const isGuest = Boolean(guestSession && !firebaseUser);
  const activeProfile = isGuest ? guestSession!.profile : profile;
  const activeDocuments = isGuest ? guestSession!.documents : documents;
  const activeFolders = isGuest ? guestSession!.folders : folders;
  const activeActivities = isGuest ? guestSession!.activities : activities;
  const activeDrafts = isGuest ? guestSession!.drafts : drafts;

  const signInWithGoogle = async () => {
    if (!auth) throw new Error('Firebase Auth is not configured.');
    await signInWithPopup(auth, googleProvider);
  };

  const signInWithEmail = async (email: string, password: string) => {
    if (!auth) throw new Error('Firebase Auth is not configured.');
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    if (!cred.user.emailVerified) {
      await sendEmailVerification(cred.user);
      throw new Error('Verification email sent. Please verify your email address and sign in again.');
    }
  };

  const signUpWithEmail = async (name: string, email: string, password: string) => {
    if (!auth) throw new Error('Firebase Auth is not configured.');
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (name.trim()) {
      await updateProfile(cred.user, { displayName: name.trim().slice(0, 120) });
    }
    await sendEmailVerification(cred.user);
    throw new Error('Account created. A verification link was sent to your email—verify it, then sign in.');
  };

  const enterGuestMode = async () => {
    const res = await fetch('/api/auth/guest', { method: 'POST' });
    if (!res.ok) {
      throw new Error('Unable to start Guest Mode session.');
    }
    const data = (await res.json()) as { guestToken: string; guestId: string };
    guestTokenRef.current = data.guestToken;
    const now = new Date();
    setGuestSession({
      guestId: data.guestId,
      guestToken: data.guestToken,
      profile: {
        uid: data.guestId,
        email: 'Guest Session (Local)',
        displayName: 'Guest User',
        plan: 'free',
        storageUsedBytes: 0,
        storageLimitBytes: PLAN_CONFIGS.free.storageLimitBytes,
        aiRequestsUsed: 0,
        aiRequestsLimit: 40,
        themePreference: 'light',
        createdAt: now,
        updatedAt: now,
      },
      documents: [],
      folders: [],
      activities: [],
      drafts: [],
    });
  };

  const logout = async () => {
    guestTokenRef.current = null;
    setGuestSession(null);
    if (auth && firebaseUser) {
      await signOut(auth);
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
    if (isGuest) {
      setGuestSession((prev) => {
        if (!prev) return prev;
        const nextPlan = updates.plan ? PLAN_CONFIGS[updates.plan] : null;
        return {
          ...prev,
          profile: {
            ...prev.profile,
            displayName: updates.displayName !== undefined ? updates.displayName.trim().slice(0, 120) || 'Guest User' : prev.profile.displayName,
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
      if (updates.plan) {
        const nextPlan = PLAN_CONFIGS[updates.plan];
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
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        storageUsedBytes: (profile?.storageUsedBytes ?? 0) + record.sizeBytes,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, docPath);
    }
  };

  const updateDocumentRecord = async (
    docId: string,
    updates: Partial<Pick<DocumentRecord, 'name' | 'isFavorite' | 'folderId' | 'tags'>>,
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
                { id, ownerId: prev.guestId, name: name.slice(0, 80), color, createdAt: now, updatedAt: now },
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
  }) => {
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
      return;
    }

    if (!firebaseUser || !db) return;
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
      handleFirestoreError(err, OperationType.DELETE, `users/${firebaseUser.uid}/activities/${activityId}`);
    }
  };

  const clearAllActivities = async () => {
    if (isGuest) {
      setGuestSession((prev) => (prev ? { ...prev, activities: [] } : prev));
      return;
    }
    if (!firebaseUser || !db) return;
    try {
      const batch = writeBatch(db);
      activities.forEach((a) => {
        batch.delete(doc(db, 'users', firebaseUser.uid, 'activities', a.id));
      });
      await batch.commit();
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

    const subcollections = ['documents', 'folders', 'activities', 'drafts'] as const;
    for (const sub of subcollections) {
      const q = query(collection(db, 'users', uid, sub), where('ownerId', '==', uid));
      const snap = await getDocs(q);
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      if (!snap.empty) {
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
        profile: activeProfile,
        documents: activeDocuments,
        folders: activeFolders,
        activities: activeActivities,
        drafts: activeDrafts,
        loading,
        authReady,
        configStatus,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        enterGuestMode,
        logout,
        logActivity,
        incrementAiUsage,
        updateUserProfileSettings,
        addDocumentRecord,
        updateDocumentRecord,
        deleteDocumentRecord,
        createFolderRecord,
        deleteFolderRecord,
        saveDraftRecord,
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

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export const PRIMARY_ADMIN_EMAIL = 'maind.go2000@gmail.com';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isGuest?: boolean;
  isAdmin?: boolean;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
}

export interface ServerPlatformConfig {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  maintenanceSchedule: string;
  maintenanceUpdateItems: string[];
  announcementEnabled: boolean;
  announcementText: string;
  phase2Visible: boolean;
  appUpdateEnabled: boolean;
  appUpdateAutoDetect: boolean;
  appUpdateVersion: string;
  appUpdateTitle: string;
  appUpdateMessage: string;
  appUpdateUrl: string;
  appUpdateForce: boolean;
  appUpdateNonce: string;
}

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;
let derivedGuestSecret: string | null = null;
const guestRateMap = new Map<string, { count: number; resetAt: number }>();
const activeGuestSessions = new Map<string, { createdAt: number; lastSeenAt: number; expiresAt: number }>();
let totalGuestSessionsIssued = 0;
const GUEST_HOURLY_LIMIT = 40;

let cachedPlatformConfig: { value: ServerPlatformConfig; fetchedAt: number } | null = null;
const PLATFORM_CONFIG_TTL_MS = 10000;
const USER_AUTH_META_TTL_MS = 15000;
const adminCheckCache = new Map<string, { value: boolean; fetchedAt: number }>();
const restrictionCheckCache = new Map<
  string,
  { value: { restricted: boolean; reason?: string }; fetchedAt: number }
>();

const DEFAULT_SERVER_CONFIG: ServerPlatformConfig = {
  maintenanceMode: false,
  maintenanceMessage:
    'DOXORA is currently undergoing scheduled maintenance to improve your experience. We are working to bring you a better, faster and more reliable platform.',
  maintenanceSchedule: 'Scheduled Maintenance Window · Active Upgrade in Progress',
  maintenanceUpdateItems: [
    'Improved Guest Mode reliability and persistent browser sessions',
    'Upgraded Security Center protections and account monitoring',
    'Infrastructure preparation for upcoming Phase 2 document tools',
    'General performance improvements and stability refinements',
  ],
  announcementEnabled: true,
  announcementText:
    'NEW UPDATE COMING SOON! IF YOU HAVE ANY SUGGESTIONS OR COMPLAINTS ABOUT THE APP, YOU CAN CONTACT US AT support.maindgo@gmail.com. FEEL FREE TO SHARE YOUR OPINIONS WITH US. WE APPRECIATE YOUR SUGGESTIONS!',
  phase2Visible: true,
  appUpdateEnabled: false,
  appUpdateAutoDetect: true,
  appUpdateVersion: 'v1.1.0',
  appUpdateTitle: 'New Update Available',
  appUpdateMessage:
    'A newer version of DOXORA is live with the latest code updates, fixes, and features. Click below to download and launch the updated web app.',
  appUpdateUrl: '',
  appUpdateForce: false,
  appUpdateNonce: '',
};

function getGuestSigningSecret(): string {
  const envSecret = process.env.GUEST_SESSION_SECRET?.trim();
  if (envSecret) return envSecret;
  if (!derivedGuestSecret) {
    const cfg = getFirebaseConfig();
    const seed = [
      process.env.GEMINI_API_KEY || '',
      process.env.GOOGLE_API_KEY || '',
      cfg?.projectId || '',
      cfg?.firestoreDatabaseId || '',
      'doxora-guest-session-hmac-v1',
    ].join('|');
    derivedGuestSecret = crypto.createHash('sha256').update(seed).digest('hex');
  }
  return derivedGuestSecret;
}

export function issueGuestToken(): { guestToken: string; guestId: string; expiresAt: number } {
  const guestId = `guest_${crypto.randomBytes(8).toString('hex')}`;
  const now = Date.now();
  const expiresAt = now + 24 * 60 * 60 * 1000;
  const payload = `${guestId}.${expiresAt}`;
  const sig = crypto
    .createHmac('sha256', getGuestSigningSecret())
    .update(payload)
    .digest('hex');

  activeGuestSessions.set(guestId, { createdAt: now, lastSeenAt: now, expiresAt });
  totalGuestSessionsIssued += 1;
  pruneExpiredGuests(now);

  return {
    guestToken: `dx_guest_${payload}.${sig}`,
    guestId,
    expiresAt,
  };
}

function pruneExpiredGuests(now = Date.now()): void {
  for (const [id, info] of activeGuestSessions.entries()) {
    if (info.expiresAt <= now) {
      activeGuestSessions.delete(id);
    }
  }
}

export function getGuestSessionMetrics(): {
  activeGuestCount: number;
  totalGuestSessionsIssued: number;
} {
  pruneExpiredGuests();
  return {
    activeGuestCount: activeGuestSessions.size,
    totalGuestSessionsIssued,
  };
}

function verifyGuestToken(token: string): { uid: string } | null {
  if (!token.startsWith('dx_guest_')) return null;
  const body = token.slice('dx_guest_'.length);
  const parts = body.split('.');
  if (parts.length !== 3) return null;
  const [guestId, expStr, providedSig] = parts;
  if (!guestId.startsWith('guest_') || !/^[a-zA-Z0-9_]+$/.test(guestId)) return null;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return null;

  const expectedSig = crypto
    .createHmac('sha256', getGuestSigningSecret())
    .update(`${guestId}.${expStr}`)
    .digest('hex');

  const a = Buffer.from(providedSig, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  const existing = activeGuestSessions.get(guestId);
  activeGuestSessions.set(guestId, {
    createdAt: existing?.createdAt ?? Date.now(),
    lastSeenAt: Date.now(),
    expiresAt: exp,
  });

  return { uid: guestId };
}

function checkGuestRateLimit(guestId: string): boolean {
  const now = Date.now();
  const entry = guestRateMap.get(guestId);
  if (!entry || now > entry.resetAt) {
    guestRateMap.set(guestId, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return true;
  }
  if (entry.count >= GUEST_HOURLY_LIMIT) {
    return false;
  }
  entry.count += 1;
  return true;
}

export function getFirebaseConfig(): FirebaseAppletConfig | null {
  if (cachedConfig) return cachedConfig;

  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const candidatePaths = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(moduleDir, '../../firebase-applet-config.json'),
  ];

  for (const configPath of candidatePaths) {
    if (!fs.existsSync(configPath)) continue;
    try {
      const raw = fs.readFileSync(configPath, 'utf-8');
      const parsed = JSON.parse(raw) as FirebaseAppletConfig;
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        cachedConfig = parsed;
        return cachedConfig;
      }
    } catch {
      // try next candidate
    }
  }

  const envProjectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  if (envProjectId && envProjectId !== 'remixed-project-id') {
    cachedConfig = {
      projectId: envProjectId,
      firestoreDatabaseId: (
        process.env.FIREBASE_DATABASE_ID ||
        process.env.VITE_FIREBASE_DATABASE_ID ||
        ''
      ).trim() || undefined,
      storageBucket: (
        process.env.FIREBASE_STORAGE_BUCKET ||
        process.env.VITE_FIREBASE_STORAGE_BUCKET ||
        ''
      ).trim() || undefined,
    };
    return cachedConfig;
  }

  return null;
}

function getFirestoreRestBaseUrl(): string | null {
  const cfg = getFirebaseConfig();
  if (!cfg?.projectId) return null;
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}

interface FirestoreRestField {
  booleanValue?: boolean;
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  arrayValue?: { values?: FirestoreRestField[] };
}

function readRestBool(fields: Record<string, FirestoreRestField> | undefined, key: string, fallback: boolean): boolean {
  const val = fields?.[key]?.booleanValue;
  return typeof val === 'boolean' ? val : fallback;
}

function readRestString(fields: Record<string, FirestoreRestField> | undefined, key: string, fallback: string): string {
  const val = fields?.[key]?.stringValue;
  return typeof val === 'string' ? val : fallback;
}

function readRestStringArray(
  fields: Record<string, FirestoreRestField> | undefined,
  key: string,
  fallback: string[],
): string[] {
  const arr = fields?.[key]?.arrayValue?.values;
  if (!Array.isArray(arr) || arr.length === 0) return fallback;
  const strings = arr
    .map((v) => (typeof v?.stringValue === 'string' ? v.stringValue.trim() : ''))
    .filter(Boolean);
  return strings.length > 0 ? strings : fallback;
}

function readRestNumber(fields: Record<string, FirestoreRestField> | undefined, key: string, fallback: number): number {
  const entry = fields?.[key];
  if (!entry) return fallback;
  if (typeof entry.doubleValue === 'number') return entry.doubleValue;
  if (typeof entry.integerValue === 'string') {
    const num = Number(entry.integerValue);
    return Number.isFinite(num) ? num : fallback;
  }
  return fallback;
}

export function invalidatePlatformConfigCache(): void {
  cachedPlatformConfig = null;
}

export async function fetchPlatformConfigFromFirestore(
  forceFresh = false,
): Promise<ServerPlatformConfig> {
  const now = Date.now();
  if (
    !forceFresh &&
    cachedPlatformConfig &&
    now - cachedPlatformConfig.fetchedAt < PLATFORM_CONFIG_TTL_MS
  ) {
    return cachedPlatformConfig.value;
  }

  const baseUrl = getFirestoreRestBaseUrl();
  if (!baseUrl) return DEFAULT_SERVER_CONFIG;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${baseUrl}/system/platformConfig`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return DEFAULT_SERVER_CONFIG;
    }
    const json = (await res.json()) as { fields?: Record<string, FirestoreRestField> };
    const fields = json.fields;
    const value: ServerPlatformConfig = {
      maintenanceMode: readRestBool(fields, 'maintenanceMode', false),
      maintenanceMessage: readRestString(
        fields,
        'maintenanceMessage',
        DEFAULT_SERVER_CONFIG.maintenanceMessage,
      ),
      maintenanceSchedule: readRestString(
        fields,
        'maintenanceSchedule',
        DEFAULT_SERVER_CONFIG.maintenanceSchedule,
      ),
      maintenanceUpdateItems: readRestStringArray(
        fields,
        'maintenanceUpdateItems',
        DEFAULT_SERVER_CONFIG.maintenanceUpdateItems,
      ),
      announcementEnabled: readRestBool(fields, 'announcementEnabled', true),
      announcementText: readRestString(
        fields,
        'announcementText',
        DEFAULT_SERVER_CONFIG.announcementText,
      ),
      phase2Visible: readRestBool(fields, 'phase2Visible', true),
      appUpdateEnabled: readRestBool(fields, 'appUpdateEnabled', false),
      appUpdateAutoDetect: readRestBool(fields, 'appUpdateAutoDetect', true),
      appUpdateVersion: readRestString(
        fields,
        'appUpdateVersion',
        DEFAULT_SERVER_CONFIG.appUpdateVersion,
      ),
      appUpdateTitle: (() => {
        const raw = readRestString(fields, 'appUpdateTitle', DEFAULT_SERVER_CONFIG.appUpdateTitle);
        return /\bapk\b/i.test(raw) ? DEFAULT_SERVER_CONFIG.appUpdateTitle : raw;
      })(),
      appUpdateMessage: (() => {
        const raw = readRestString(
          fields,
          'appUpdateMessage',
          DEFAULT_SERVER_CONFIG.appUpdateMessage,
        );
        return /\bapk\b/i.test(raw) || /\bandroid app\b/i.test(raw)
          ? DEFAULT_SERVER_CONFIG.appUpdateMessage
          : raw;
      })(),
      appUpdateUrl: '',
      appUpdateForce: readRestBool(fields, 'appUpdateForce', false),
      appUpdateNonce: readRestString(fields, 'appUpdateNonce', ''),
    };
    cachedPlatformConfig = { value, fetchedAt: now };
    return value;
  } catch {
    return DEFAULT_SERVER_CONFIG;
  } finally {
    clearTimeout(timeout);
  }
}

async function checkAdminDocExists(uid: string, idToken: string): Promise<boolean> {
  const now = Date.now();
  const cached = adminCheckCache.get(uid);
  if (cached && now - cached.fetchedAt < USER_AUTH_META_TTL_MS) {
    return cached.value;
  }
  const baseUrl = getFirestoreRestBaseUrl();
  if (!baseUrl) return false;
  try {
    const res = await fetch(`${baseUrl}/admins/${encodeURIComponent(uid)}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });
    const value = res.ok;
    if (adminCheckCache.size > 500) adminCheckCache.clear();
    adminCheckCache.set(uid, { value, fetchedAt: now });
    return value;
  } catch {
    return false;
  }
}

async function checkUserAccountRestriction(
  uid: string,
  idToken: string,
): Promise<{ restricted: boolean; reason?: string }> {
  const now = Date.now();
  const cached = restrictionCheckCache.get(uid);
  if (cached && now - cached.fetchedAt < USER_AUTH_META_TTL_MS) {
    return cached.value;
  }
  const baseUrl = getFirestoreRestBaseUrl();
  if (!baseUrl) return { restricted: false };
  try {
    const res = await fetch(`${baseUrl}/users/${encodeURIComponent(uid)}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!res.ok) return { restricted: false };
    const json = (await res.json()) as { fields?: Record<string, FirestoreRestField> };
    const fields = json.fields;
    const isDeactivated = readRestBool(fields, 'isDeactivated', false);
    const status = readRestString(fields, 'accountStatus', 'active');
    const restrictedUntilMs = readRestNumber(fields, 'restrictedUntilMs', 0);
    const reason = readRestString(fields, 'moderationReason', '');

    let result: { restricted: boolean; reason?: string } = { restricted: false };
    if (isDeactivated) {
      result = {
        restricted: true,
        reason: reason || 'Your account has been deactivated by an administrator.',
      };
    } else if (status === 'permanently_blocked') {
      result = {
        restricted: true,
        reason: reason || 'Your account has been permanently blocked for policy violations.',
      };
    } else if (status === 'temporary_block' && restrictedUntilMs > Date.now()) {
      result = {
        restricted: true,
        reason: reason || 'Your account is temporarily restricted by an administrator.',
      };
    }
    if (restrictionCheckCache.size > 500) restrictionCheckCache.clear();
    restrictionCheckCache.set(uid, { value: result, fetchedAt: now });
    return result;
  } catch {
    return { restricted: false };
  }
}

function getAdminApp(): App | null {
  const config = getFirebaseConfig();
  if (!config?.projectId) return null;
  if (getApps().length > 0) return getApp();
  return initializeApp({ projectId: config.projectId });
}

export async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in or enter Guest Mode.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 8192) {
    res.status(401).json({ error: 'Invalid authentication token.' });
    return;
  }

  // Check server-signed Guest session token first
  if (token.startsWith('dx_guest_')) {
    const verifiedGuest = verifyGuestToken(token);
    if (!verifiedGuest) {
      res.status(401).json({
        error: 'Guest session expired. Refreshing guest session.',
        code: 'GUEST_TOKEN_EXPIRED',
      });
      return;
    }

    const platformCfg = await fetchPlatformConfigFromFirestore();
    if (platformCfg.maintenanceMode) {
      res.status(503).json({
        error: 'DOXORA is currently undergoing scheduled maintenance. Please try again later.',
        code: 'MAINTENANCE_MODE',
      });
      return;
    }

    if (!checkGuestRateLimit(verifiedGuest.uid)) {
      res.status(429).json({
        error: 'Guest hourly AI request limit reached. Sign in with Google for higher limits.',
      });
      return;
    }
    req.authUser = {
      uid: verifiedGuest.uid,
      email: 'guest@doxora.local',
      emailVerified: true,
      isGuest: true,
      isAdmin: false,
    };
    next();
    return;
  }

  const app = getAdminApp();
  if (!app) {
    res.status(503).json({
      error: 'Firebase is not configured yet. Complete Firebase setup in the project root.',
      code: 'FIREBASE_NOT_CONFIGURED',
    });
    return;
  }

  try {
    const decoded = await getAuth(app).verifyIdToken(token);
    const provider = (decoded.firebase as { sign_in_provider?: string } | undefined)?.sign_in_provider;
    const isFirebaseAnon = provider === 'anonymous';

    if (isFirebaseAnon) {
      const platformCfg = await fetchPlatformConfigFromFirestore();
      if (platformCfg.maintenanceMode) {
        res.status(503).json({
          error: 'DOXORA is currently undergoing scheduled maintenance. Please try again later.',
          code: 'MAINTENANCE_MODE',
        });
        return;
      }
      req.authUser = {
        uid: decoded.uid,
        email: 'guest@doxora.local',
        emailVerified: true,
        isGuest: true,
        isAdmin: false,
      };
      next();
      return;
    }

    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Please verify your email address before accessing DOXORA tools.' });
      return;
    }

    const email = (decoded.email ?? '').toLowerCase();
    const isPrimaryAdmin = email === PRIMARY_ADMIN_EMAIL && Boolean(decoded.email_verified);

    const [adminDocOk, platformCfg, restriction] = await Promise.all([
      isPrimaryAdmin ? Promise.resolve(true) : checkAdminDocExists(decoded.uid, token),
      fetchPlatformConfigFromFirestore(),
      isPrimaryAdmin
        ? Promise.resolve({ restricted: false } as { restricted: boolean; reason?: string })
        : checkUserAccountRestriction(decoded.uid, token),
    ]);
    const isAdminRecord = isPrimaryAdmin || adminDocOk;

    if (!isAdminRecord) {
      if (platformCfg.maintenanceMode) {
        res.status(503).json({
          error: 'DOXORA is currently undergoing scheduled maintenance. Please try again later.',
          code: 'MAINTENANCE_MODE',
        });
        return;
      }

      if (restriction.restricted) {
        res.status(403).json({
          error: restriction.reason || 'Your account access has been restricted.',
          code: 'ACCOUNT_RESTRICTED',
        });
        return;
      }
    }

    req.authUser = {
      uid: decoded.uid,
      email: decoded.email ?? '',
      emailVerified: Boolean(decoded.email_verified),
      isGuest: false,
      isAdmin: isAdminRecord,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Your session has expired or is invalid. Please sign in again.' });
  }
}

export function requireAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.authUser || req.authUser.isGuest || !req.authUser.isAdmin) {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

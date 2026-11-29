import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isGuest?: boolean;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
}

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;
const EPHEMERAL_GUEST_SECRET = crypto.randomBytes(32).toString('hex');
const guestRateMap = new Map<string, { count: number; resetAt: number }>();
const GUEST_HOURLY_LIMIT = 40;

function getGuestSigningSecret(): string {
  return process.env.GUEST_SESSION_SECRET?.trim() || EPHEMERAL_GUEST_SECRET;
}

export function issueGuestToken(): { guestToken: string; guestId: string; expiresAt: number } {
  const guestId = `guest_${crypto.randomBytes(8).toString('hex')}`;
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
  const payload = `${guestId}.${expiresAt}`;
  const sig = crypto
    .createHmac('sha256', getGuestSigningSecret())
    .update(payload)
    .digest('hex');
  return {
    guestToken: `dx_guest_${payload}.${sig}`,
    guestId,
    expiresAt,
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
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) return null;
  try {
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    if (!parsed.projectId || parsed.projectId === 'remixed-project-id') {
      return null;
    }
    cachedConfig = parsed;
    return cachedConfig;
  } catch {
    return null;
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
      res.status(401).json({ error: 'Guest session expired. Please restart Guest Mode.' });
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
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Please verify your email address before accessing AI tools.' });
      return;
    }
    req.authUser = {
      uid: decoded.uid,
      email: decoded.email ?? '',
      emailVerified: Boolean(decoded.email_verified),
      isGuest: false,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Your session has expired or is invalid. Please sign in again.' });
  }
}

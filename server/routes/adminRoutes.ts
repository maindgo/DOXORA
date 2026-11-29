import { Router, type Response } from 'express';
import {
  getGuestSessionMetrics,
  invalidatePlatformConfigCache,
  requireAdminAuth,
  requireFirebaseAuth,
  type AuthenticatedRequest,
} from '../lib/firebaseAuth.ts';

export const adminRouter = Router();

adminRouter.use(requireFirebaseAuth);
adminRouter.use(requireAdminAuth);

adminRouter.get('/session', (req: AuthenticatedRequest, res: Response) => {
  res.json({
    isAdmin: true,
    uid: req.authUser!.uid,
    email: req.authUser!.email,
  });
});

adminRouter.get('/guest-metrics', (_req: AuthenticatedRequest, res: Response) => {
  res.json(getGuestSessionMetrics());
});

adminRouter.post('/config-refresh', (_req: AuthenticatedRequest, res: Response) => {
  invalidatePlatformConfigCache();
  res.json({ refreshed: true });
});

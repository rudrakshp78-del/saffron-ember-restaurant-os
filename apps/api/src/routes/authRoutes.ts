import { Router } from 'express';
import { ROLE_PERMISSIONS } from '@restaurant/shared';
import type { RestaurantRepository } from '../repositories/types.js';
import { requireStaffRole } from '../middleware/auth.js';

export function createAuthRouter(repo: RestaurantRepository): Router {
  const router = Router();

  router.get('/me', requireStaffRole(repo, ROLE_PERMISSIONS.VIEW_KITCHEN), (req, res) => {
    res.json({ staff: req.staff });
  });

  return router;
}

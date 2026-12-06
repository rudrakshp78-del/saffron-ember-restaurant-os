import { Router } from 'express';
import { z } from 'zod';
import {
  kitchenPrioritySchema,
  kitchenTaskUpdateSchema,
  ROLE_PERMISSIONS,
} from '@restaurant/shared';
import type { RestaurantRepository } from '../repositories/types.js';
import { requireStaffRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/errors.js';

export function createKitchenRouter(repo: RestaurantRepository): Router {
  const router = Router();
  const requireKitchen = requireStaffRole(repo, ROLE_PERMISSIONS.VIEW_KITCHEN);

  router.get(
    '/stations',
    requireKitchen,
    asyncHandler(async (req, res) => {
      const catalog = await repo.getMenuCatalog(req.staff!.restaurantId, true);
      res.json({ stations: catalog.stations });
    })
  );

  router.get(
    '/tasks',
    requireKitchen,
    asyncHandler(async (req, res) => {
      const stationId = typeof req.query.stationId === 'string' ? req.query.stationId : undefined;
      const tasks = await repo.listKitchenTasks(req.staff!.restaurantId, stationId);
      res.json({ tasks });
    })
  );

  router.patch(
    '/tasks/:id/status',
    requireKitchen,
    validateBody(kitchenTaskUpdateSchema),
    asyncHandler(async (req, res) => {
      const { status } = req.body as { status: 'ACCEPTED' | 'PREPARING' | 'READY' | 'SERVED' };
      const result = await repo.updateKitchenTaskStatus({
        restaurantId: req.staff!.restaurantId,
        taskId: req.params.id,
        staffId: req.staff!.userId,
        status,
      });
      res.json(result);
    })
  );

  router.patch(
    '/tasks/:id/priority',
    requireKitchen,
    validateBody(kitchenPrioritySchema),
    asyncHandler(async (req, res) => {
      const { priority } = req.body as { priority: 'NORMAL' | 'HIGH' | 'URGENT' };
      const task = await repo.updateKitchenTaskPriority(
        req.staff!.restaurantId,
        req.params.id,
        req.staff!.userId,
        priority
      );
      res.json({ task });
    })
  );

  router.post(
    '/notify-manager',
    requireKitchen,
    validateBody(
      z.object({
        message: z.string().trim().min(2).max(250),
        orderId: z.string().uuid().optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const { message, orderId } = req.body as { message: string; orderId?: string };
      await repo.notifyManagerFromKitchen(
        req.staff!.restaurantId,
        req.staff!.userId,
        message,
        orderId
      );
      res.json({ ok: true });
    })
  );

  return router;
}

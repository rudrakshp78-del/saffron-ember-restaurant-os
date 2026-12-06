import type { NextFunction, Request, Response } from 'express';
import type { StaffRole } from '@restaurant/shared';
import type { RestaurantRepository, StaffProfile, TableSessionRecord } from '../repositories/types.js';
import { AppError } from '../utils/errors.js';
import { hashToken, verifyCustomerToken } from '../utils/crypto.js';

declare global {
  namespace Express {
    interface Request {
      customerSession?: TableSessionRecord;
      staff?: StaffProfile;
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  if (typeof req.query.access_token === 'string' && req.query.access_token.trim()) {
    return req.query.access_token.trim();
  }
  return null;
}

export function extractCustomerSessionToken(req: Request): string | null {
  const header = req.headers['x-customer-session'];
  if (typeof header === 'string' && header.trim()) {
    return header.trim();
  }
  if (typeof req.query.session_token === 'string' && req.query.session_token.trim()) {
    return req.query.session_token.trim();
  }
  return null;
}

export function requireCustomerSession(repo: RestaurantRepository, hmacSecret: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = extractCustomerSessionToken(req);
      if (!token) {
        throw new AppError(401, 'CUSTOMER_SESSION_REQUIRED', 'Scan a valid table QR code to begin ordering.');
      }

      const verified = verifyCustomerToken(token, hmacSecret);
      if (!verified) {
        throw new AppError(401, 'CUSTOMER_SESSION_INVALID', 'Your table ordering session has expired or is invalid.');
      }

      const session = await repo.getCustomerSessionByTokenHash(hashToken(token));
      if (!session || session.id !== verified.sid || session.table_id !== verified.tid) {
        throw new AppError(401, 'CUSTOMER_SESSION_CLOSED', 'This table session has been closed. Please scan the table QR again.');
      }

      req.customerSession = session;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireStaffRole(
  repo: RestaurantRepository,
  allowedRoles: ReadonlySet<StaffRole>
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        throw new AppError(401, 'STAFF_AUTH_REQUIRED', 'Staff authentication required.');
      }

      const staff = await repo.getStaffProfile(token);
      if (!staff || !staff.isActive) {
        throw new AppError(401, 'STAFF_AUTH_INVALID', 'Invalid or inactive staff session.');
      }

      const hasAllowed = staff.roles.some((r) => allowedRoles.has(r));
      if (!hasAllowed) {
        throw new AppError(
          403,
          'FORBIDDEN_ROLE',
          `Role (${staff.primaryRole}) does not have permission for this operation.`
        );
      }

      req.staff = staff;
      next();
    } catch (err) {
      next(err);
    }
  };
}

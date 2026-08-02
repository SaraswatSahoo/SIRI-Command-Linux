import type { Request, Response, NextFunction } from 'express';
import { AuthenticationError } from '../../core/errors/index.js';
import { env } from '../../config/env.js';

export const authMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const token = req.headers.authorization?.replace('Bearer ', '') || req.headers['x-api-key'];
  if (env.SIRI_API_KEY && token !== env.SIRI_API_KEY) {
    throw new AuthenticationError();
  }
  next();
};

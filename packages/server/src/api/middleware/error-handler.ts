import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../../core/errors/index.js';
import { createLogger } from '../../utils/logger.js';

const log = createLogger('error-handler');

export const errorHandler = (err: Error, req: Request, res: Response, next: NextFunction) => {
  log.error({ err }, 'Unhandled error');
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: 'Internal Server Error' });
};

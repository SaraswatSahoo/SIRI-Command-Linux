import { Router } from 'express';

export const healthRouter: Router = Router();
healthRouter.get('/', (req, res) => res.json({ status: 'ok', time: new Date() }));

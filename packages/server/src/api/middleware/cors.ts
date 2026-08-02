import cors from 'cors';

export const corsMiddleware = cors({
  origin: '*', // Adjust for prod
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
});

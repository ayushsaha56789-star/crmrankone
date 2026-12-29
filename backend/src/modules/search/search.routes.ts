import { Router } from 'express';
import { searchQuerySchema } from '@rankone/shared';
import { endpoint } from '../../middleware/endpoint.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { searchAll } from './search.service.js';

export const searchRouter = Router();

// Type-ahead fires often; this only stops scripted scraping.
const searchLimit = rateLimit({
  name: 'search',
  windowSeconds: 60,
  max: 120,
  key: (req) => req.auth?.userId,
});

searchRouter.get(
  '/',
  searchLimit,
  endpoint({ query: searchQuerySchema }, ({ auth, query }) => searchAll(auth, query)),
);

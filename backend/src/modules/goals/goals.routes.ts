import { Router } from 'express';
import { z } from 'zod';
import { goalCreateSchema, goalUpdateSchema, objectIdSchema } from '@rankone/shared';
import { endpoint } from '../../middleware/endpoint.js';
import * as goals from './goals.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

/** Everyone can see the goals that concern them and set their own; the service checks who may set whose. */
export const goalsRouter = Router();

goalsRouter.get(
  '/',
  endpoint({}, ({ auth }) => goals.listGoals(auth)),
);

goalsRouter.post(
  '/',
  endpoint({ body: goalCreateSchema }, async ({ auth, body, res }) => {
    res.status(201);
    return goals.createGoal(auth, body);
  }),
);

goalsRouter.get(
  '/:id',
  endpoint({ params: idParams }, ({ auth, params }) => goals.getGoal(auth, params.id)),
);

goalsRouter.patch(
  '/:id',
  endpoint({ params: idParams, body: goalUpdateSchema }, ({ auth, params, body }) =>
    goals.updateGoal(auth, params.id, body),
  ),
);

goalsRouter.delete(
  '/:id',
  endpoint({ params: idParams }, ({ auth, params }) => goals.deleteGoal(auth, params.id)),
);

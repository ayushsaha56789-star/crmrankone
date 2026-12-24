import { Router } from 'express';
import { z } from 'zod';
import {
  objectIdSchema,
  taskCreateSchema,
  taskListQuerySchema,
  taskSummaryQuerySchema,
  taskUpdateSchema,
} from '@rankone/shared';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import * as tasks from './tasks.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

export const tasksRouter = Router();

tasksRouter.get(
  '/',
  requirePermission('tasks:view'),
  endpoint({ query: taskListQuerySchema }, ({ auth, query }) => tasks.listTasks(auth, query)),
);

tasksRouter.get(
  '/summary',
  requirePermission('tasks:view'),
  endpoint({ query: taskSummaryQuerySchema }, ({ auth, query }) => tasks.taskSummary(auth, query.dayEnd)),
);

tasksRouter.post(
  '/',
  requirePermission('tasks:manage'),
  endpoint({ body: taskCreateSchema }, async ({ auth, body, res }) => {
    res.status(201);
    return tasks.createTask(auth, body);
  }),
);

tasksRouter.get(
  '/:id',
  requirePermission('tasks:view'),
  endpoint({ params: idParams }, ({ auth, params }) => tasks.getTask(auth, params.id)),
);

tasksRouter.patch(
  '/:id',
  requirePermission('tasks:manage'),
  endpoint({ params: idParams, body: taskUpdateSchema }, ({ auth, params, body }) =>
    tasks.updateTask(auth, params.id, body),
  ),
);

tasksRouter.delete(
  '/:id',
  requirePermission('tasks:manage'),
  endpoint({ params: idParams }, ({ auth, params }) => tasks.deleteTask(auth, params.id)),
);

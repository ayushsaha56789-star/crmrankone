import { Router } from 'express';
import { z } from 'zod';
import { objectIdSchema, teamInputSchema, teamUpdateSchema } from '@rankone/shared';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import * as teams from './teams.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

export const teamsRouter = Router();

teamsRouter.get(
  '/',
  requirePermission('teams:view'),
  endpoint({}, () => teams.listTeams()),
);

teamsRouter.post(
  '/',
  requirePermission('teams:manage'),
  endpoint({ body: teamInputSchema }, async ({ auth, body, req, res }) => {
    res.status(201);
    return teams.createTeam(auth, body, req);
  }),
);

teamsRouter.patch(
  '/:id',
  requirePermission('teams:manage'),
  endpoint({ params: idParams, body: teamUpdateSchema }, ({ auth, params, body, req }) =>
    teams.updateTeam(auth, params.id, body, req),
  ),
);

teamsRouter.delete(
  '/:id',
  requirePermission('teams:manage'),
  endpoint({ params: idParams }, ({ auth, params, req }) => teams.deleteTeam(auth, params.id, req)),
);

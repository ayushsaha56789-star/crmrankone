import { Router } from 'express';
import { authenticate } from './middleware/auth.js';
import { rateLimit } from './middleware/rateLimit.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { leadsRouter } from './modules/leads/leads.routes.js';
import { organizationRouter } from './modules/organizations/organizations.routes.js';
import { rolesRouter } from './modules/roles/roles.routes.js';
import { teamsRouter } from './modules/teams/teams.routes.js';
import { usersRouter } from './modules/users/users.routes.js';

export const v1 = Router();

// Broad per-IP ceiling; sensitive endpoints add their own stricter limits.
v1.use(rateLimit({ name: 'api-ip', windowSeconds: 15 * 60, max: 3000 }));

v1.use('/health', healthRouter);
v1.use('/auth', authRouter);

// Everything below requires a signed-in user and runs in their tenant context.
v1.use(authenticate);
v1.use('/users', usersRouter);
v1.use('/roles', rolesRouter);
v1.use('/teams', teamsRouter);
v1.use('/organization', organizationRouter);
v1.use('/audit-logs', auditRouter);
v1.use('/leads', leadsRouter);
v1.use('/dashboard', dashboardRouter);

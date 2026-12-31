import { Router } from 'express';
import { authenticate } from './middleware/auth.js';
import { rateLimit } from './middleware/rateLimit.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { companiesRouter } from './modules/companies/companies.routes.js';
import { contactsRouter } from './modules/contacts/contacts.routes.js';
import { customFieldsRouter } from './modules/customFields/customFields.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { dealsRouter } from './modules/deals/deals.routes.js';
import { exportsRouter, importsRouter } from './modules/data/data.routes.js';
import { fileContentRouter } from './modules/files/content.routes.js';
import { filesRouter } from './modules/files/files.routes.js';
import { goalsRouter } from './modules/goals/goals.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { leadsRouter } from './modules/leads/leads.routes.js';
import { listLayoutsRouter } from './modules/listLayouts/listLayouts.routes.js';
import { notesRouter } from './modules/notes/notes.routes.js';
import { organizationRouter } from './modules/organizations/organizations.routes.js';
import { pipelinesRouter } from './modules/pipelines/pipelines.routes.js';
import { rolesRouter } from './modules/roles/roles.routes.js';
import { searchRouter } from './modules/search/search.routes.js';
import { tasksRouter } from './modules/tasks/tasks.routes.js';
import { teamsRouter } from './modules/teams/teams.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { viewsRouter } from './modules/views/views.routes.js';

export const v1 = Router();

// Broad per-IP ceiling; sensitive endpoints add their own stricter limits.
v1.use(rateLimit({ name: 'api-ip', windowSeconds: 15 * 60, max: 3000 }));

v1.use('/health', healthRouter);
v1.use('/auth', authRouter);
// Signed, short-lived download links (local storage driver). The token is the authorisation.
v1.use('/files/content', fileContentRouter);

// Everything below requires a signed-in user and runs in their tenant context.
v1.use(authenticate);
v1.use('/users', usersRouter);
v1.use('/roles', rolesRouter);
v1.use('/teams', teamsRouter);
v1.use('/organization', organizationRouter);
v1.use('/audit-logs', auditRouter);
v1.use('/leads', leadsRouter);
v1.use('/companies', companiesRouter);
v1.use('/tasks', tasksRouter);
v1.use('/notes', notesRouter);
v1.use('/contacts', contactsRouter);
v1.use('/files', filesRouter);
v1.use('/search', searchRouter);
v1.use('/views', viewsRouter);
v1.use('/custom-fields', customFieldsRouter);
v1.use('/list-layouts', listLayoutsRouter);
v1.use('/imports', importsRouter);
v1.use('/exports', exportsRouter);
v1.use('/dashboard', dashboardRouter);
v1.use('/deals', dealsRouter);
v1.use('/pipelines', pipelinesRouter);
v1.use('/goals', goalsRouter);

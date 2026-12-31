import type { Permission } from '@rankone/shared';
import type { ComponentType } from 'react';
import { createBrowserRouter, Navigate, Outlet } from 'react-router';
import { GuestOnly, RequireAuth, RequirePermission } from '@/components/auth/guards';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage } from '@/features/auth/LoginPage';
import { NotFoundPage } from './NotFoundPage';
import { RouteError } from './RouteError';

/**
 * Lazy route: the page's code (and heavy deps like charts or drag-and-drop)
 * downloads only when someone navigates there. React Router resolves it before
 * rendering, so there's no Suspense flash.
 */
function page(load: () => Promise<ComponentType>, permission?: Permission) {
  return async () => {
    const Component = await load();
    return {
      element: permission ? (
        <RequirePermission permission={permission}>
          <Component />
        </RequirePermission>
      ) : (
        <Component />
      ),
    };
  };
}

export const router = createBrowserRouter([
  {
    element: <Outlet />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      // Token links from emails work whether or not someone is signed in.
      {
        path: 'verify-email',
        lazy: page(() => import('@/features/auth/VerifyEmailPage').then((m) => m.VerifyEmailPage)),
      },
      {
        path: 'invite',
        lazy: page(() => import('@/features/auth/AcceptInvitePage').then((m) => m.AcceptInvitePage)),
      },
      {
        path: 'reset-password',
        lazy: page(() => import('@/features/auth/ResetPasswordPage').then((m) => m.ResetPasswordPage)),
      },
      {
        element: <GuestOnly />,
        children: [
          { path: 'login', element: <LoginPage /> },
          {
            path: 'register',
            lazy: page(() => import('@/features/auth/RegisterPage').then((m) => m.RegisterPage)),
          },
          {
            path: 'forgot-password',
            lazy: page(() => import('@/features/auth/ForgotPasswordPage').then((m) => m.ForgotPasswordPage)),
          },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            errorElement: <RouteError />,
            children: [
              {
                path: 'dashboard',
                lazy: page(() => import('@/features/dashboard/DashboardPage').then((m) => m.DashboardPage)),
              },
              {
                path: 'leads',
                lazy: page(() => import('@/features/leads/LeadsPage').then((m) => m.LeadsPage), 'leads:view'),
              },
              {
                path: 'leads/:id',
                lazy: page(
                  () => import('@/features/leads/LeadDetailPage').then((m) => m.LeadDetailPage),
                  'leads:view',
                ),
              },
              {
                path: 'deals',
                lazy: page(() => import('@/features/deals/DealsPage').then((m) => m.DealsPage), 'deals:view'),
              },
              {
                path: 'deals/:id',
                lazy: page(
                  () => import('@/features/deals/DealDetailPage').then((m) => m.DealDetailPage),
                  'deals:view',
                ),
              },
              {
                path: 'goals',
                lazy: page(() => import('@/features/goals/GoalsPage').then((m) => m.GoalsPage)),
              },
              {
                path: 'companies',
                lazy: page(
                  () => import('@/features/companies/CompaniesPage').then((m) => m.CompaniesPage),
                  'companies:view',
                ),
              },
              {
                path: 'companies/:id',
                lazy: page(
                  () => import('@/features/companies/CompanyDetailPage').then((m) => m.CompanyDetailPage),
                  'companies:view',
                ),
              },
              {
                path: 'contacts',
                lazy: page(
                  () => import('@/features/contacts/ContactsPage').then((m) => m.ContactsPage),
                  'contacts:view',
                ),
              },
              {
                path: 'contacts/:id',
                lazy: page(
                  () => import('@/features/contacts/ContactDetailPage').then((m) => m.ContactDetailPage),
                  'contacts:view',
                ),
              },
              {
                path: 'tasks',
                lazy: page(() => import('@/features/tasks/TasksPage').then((m) => m.TasksPage), 'tasks:view'),
              },
              {
                path: 'settings',
                lazy: page(() => import('@/features/settings/SettingsLayout').then((m) => m.SettingsLayout)),
                children: [
                  { index: true, element: <Navigate to="profile" replace /> },
                  {
                    path: 'profile',
                    lazy: page(() => import('@/features/settings/ProfilePage').then((m) => m.ProfilePage)),
                  },
                  {
                    path: 'security',
                    lazy: page(() => import('@/features/settings/SecurityPage').then((m) => m.SecurityPage)),
                  },
                  {
                    path: 'workspace',
                    lazy: page(
                      () => import('@/features/settings/WorkspacePage').then((m) => m.WorkspacePage),
                      'settings:manage',
                    ),
                  },
                  {
                    path: 'fields',
                    lazy: page(
                      () => import('@/features/settings/CustomFieldsPage').then((m) => m.CustomFieldsPage),
                      'settings:manage',
                    ),
                  },
                  {
                    path: 'pipelines',
                    lazy: page(
                      () => import('@/features/settings/PipelinesPage').then((m) => m.PipelinesPage),
                      'settings:manage',
                    ),
                  },
                  {
                    path: 'members',
                    lazy: page(
                      () => import('@/features/settings/MembersPage').then((m) => m.MembersPage),
                      'members:view',
                    ),
                  },
                  {
                    path: 'teams',
                    lazy: page(
                      () => import('@/features/settings/TeamsPage').then((m) => m.TeamsPage),
                      'teams:view',
                    ),
                  },
                  {
                    path: 'roles',
                    lazy: page(
                      () => import('@/features/settings/RolesPage').then((m) => m.RolesPage),
                      'members:view',
                    ),
                  },
                  {
                    path: 'audit',
                    lazy: page(
                      () => import('@/features/settings/AuditLogPage').then((m) => m.AuditLogPage),
                      'audit:view',
                    ),
                  },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

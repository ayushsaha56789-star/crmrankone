import type {
  AuditLogDTO,
  InviteDTO,
  MemberDTO,
  OrganizationDTO,
  Paginated,
  RoleDTO,
  SessionDTO,
  TeamDTO,
} from '@rankone/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePermission } from '@/hooks/usePermission';
import { useAuth } from '@/lib/auth-store';
import { api } from '@/lib/client';

export const settingsKeys = {
  members: ['members'] as const,
  invites: ['invites'] as const,
  roles: ['roles'] as const,
  sessions: ['sessions'] as const,
  teams: ['teams'] as const,
  audit: (page: number) => ['audit', page] as const,
};

export function useMembers() {
  const canView = usePermission('members:view');
  return useQuery({
    queryKey: settingsKeys.members,
    queryFn: ({ signal }) => api.get<MemberDTO[]>('/users', undefined, { signal }),
    enabled: canView,
    staleTime: 60_000,
  });
}

/** People a lead can be assigned to. Falls back to "me" when the role can't list members. */
export function useOwnerOptions() {
  const me = useAuth((s) => s.me);
  const members = useMembers();
  if (members.data) {
    return members.data
      .filter((m) => m.status === 'active')
      .map((m) => ({ id: m.id, fullName: m.fullName, email: m.email }));
  }
  return me ? [{ id: me.user.id, fullName: me.user.fullName, email: me.user.email }] : [];
}

export function useInvites(enabled = true) {
  return useQuery({
    queryKey: settingsKeys.invites,
    queryFn: ({ signal }) => api.get<InviteDTO[]>('/users/invites', undefined, { signal }),
    enabled,
  });
}

export function useRoles() {
  const canView = usePermission('members:view');
  return useQuery({
    queryKey: settingsKeys.roles,
    queryFn: ({ signal }) => api.get<RoleDTO[]>('/roles', undefined, { signal }),
    enabled: canView,
    staleTime: 60_000,
  });
}

export function useSessions() {
  return useQuery({
    queryKey: settingsKeys.sessions,
    queryFn: ({ signal }) => api.get<SessionDTO[]>('/auth/sessions', undefined, { signal }),
  });
}

export function useAuditLogs(page: number, limit = 25) {
  return useQuery({
    queryKey: settingsKeys.audit(page),
    queryFn: ({ signal }) => api.get<Paginated<AuditLogDTO>>('/audit-logs', { page, limit }, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useUpdateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch<OrganizationDTO>('/organization', body),
    onSuccess: (organization) => {
      useAuth.getState().patchMe((me) => ({ ...me, organization }));
      void qc.invalidateQueries({ queryKey: ['leads'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useTeams() {
  const canView = usePermission('teams:view');
  return useQuery({
    queryKey: settingsKeys.teams,
    queryFn: ({ signal }) => api.get<TeamDTO[]>('/teams', undefined, { signal }),
    enabled: canView,
  });
}

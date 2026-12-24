import { zodResolver } from '@hookform/resolvers/zod';
import { inviteMemberSchema, type InviteDTO, type MemberDTO } from '@rankone/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AtSign,
  Ellipsis,
  MailPlus,
  RotateCcw,
  Search,
  Send,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermission } from '@/hooks/usePermission';
import { useAuth } from '@/lib/auth-store';
import { api } from '@/lib/client';
import { handleFormError } from '@/lib/form';
import { formatDate, formatRelative } from '@/lib/utils';
import { settingsKeys, useInvites, useMembers, useRoles } from './api';
import { SettingsSectionHeader } from './SettingsLayout';

type InviteIn = z.input<typeof inviteMemberSchema>;
type InviteOut = z.output<typeof inviteMemberSchema>;

function InviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const qc = useQueryClient();
  const roles = useRoles();
  const defaultRole = roles.data?.find((r) => r.key === 'sales_rep')?.id ?? roles.data?.[0]?.id ?? '';
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<InviteIn, unknown, InviteOut>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: { email: '', roleId: defaultRole },
  });

  useEffect(() => {
    if (open) reset({ email: '', roleId: defaultRole });
  }, [open, defaultRole, reset]);

  const invite = useMutation({
    mutationFn: (body: InviteOut) => api.post<InviteDTO>('/users/invites', body),
    onSuccess: (inv) => {
      toast.success(`Invitation sent to ${inv.email}`);
      void qc.invalidateQueries({ queryKey: settingsKeys.invites });
      onOpenChange(false);
    },
    onError: (error) => handleFormError(error, setError, ['email', 'roleId']),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Invite a teammate"
      description="They'll get an email with a link to join this workspace. Links expire after 7 days."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="invite-form"
            loading={invite.isPending}
            leftIcon={<Send className="size-4" />}
          >
            Send invite
          </Button>
        </>
      }
    >
      <form
        id="invite-form"
        onSubmit={handleSubmit((v) => invite.mutate(v))}
        noValidate
        className="space-y-4"
      >
        <Field label="Email" htmlFor="inv-email" error={errors.email?.message}>
          <Input
            id="inv-email"
            type="email"
            autoFocus
            leftIcon={<AtSign />}
            placeholder="teammate@company.com"
            aria-invalid={!!errors.email}
            {...register('email')}
          />
        </Field>
        <Field label="Role" htmlFor="inv-role" error={errors.roleId?.message} hint="You can change it later.">
          <NativeSelect id="inv-role" {...register('roleId')}>
            {roles.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </form>
    </Dialog>
  );
}

function PendingInvites() {
  const qc = useQueryClient();
  const invites = useInvites();
  const [toRevoke, setToRevoke] = useState<InviteDTO | null>(null);
  const resend = useMutation({
    mutationFn: (id: string) => api.post<InviteDTO>(`/users/invites/${id}/resend`),
    onSuccess: (inv) => {
      toast.success(`Invitation re-sent to ${inv.email}`);
      void qc.invalidateQueries({ queryKey: settingsKeys.invites });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/users/invites/${id}`),
    onSuccess: () => {
      toast.success('Invitation revoked');
      setToRevoke(null);
      void qc.invalidateQueries({ queryKey: settingsKeys.invites });
    },
  });

  if (!invites.data?.length) return null;

  return (
    <div className="mt-8">
      <h3 className="mb-3 text-sm font-semibold">
        Pending invitations <span className="ml-1 font-normal text-fg-subtle">{invites.data.length}</span>
      </h3>
      <Card>
        <ul className="divide-y divide-border">
          <AnimatePresence initial={false}>
            {invites.data.map((inv) => (
              <motion.li
                key={inv.id}
                layout
                exit={{ opacity: 0, height: 0 }}
                className="flex items-center gap-3 px-4 py-3"
              >
                <span className="flex size-8 items-center justify-center rounded-full border border-dashed border-border-strong text-fg-subtle">
                  <MailPlus className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{inv.email}</p>
                  <p className="truncate text-xs text-fg-subtle">
                    {inv.role.name} · invited {inv.invitedBy ? `by ${inv.invitedBy.fullName} ` : ''}
                    {formatRelative(inv.createdAt)} · expires {formatDate(inv.expiresAt)}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<RotateCcw className="size-3.5" />}
                  loading={resend.isPending && resend.variables === inv.id}
                  onClick={() => resend.mutate(inv.id)}
                >
                  Resend
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Revoke invitation for ${inv.email}`}
                  onClick={() => setToRevoke(inv)}
                >
                  <X className="size-4" />
                </Button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </Card>
      <ConfirmDialog
        open={toRevoke !== null}
        onOpenChange={(o) => !o && setToRevoke(null)}
        title="Revoke invitation?"
        description={`${toRevoke?.email ?? 'This person'} won't be able to join with the link they received.`}
        confirmLabel="Revoke"
        loading={revoke.isPending}
        onConfirm={() => toRevoke && revoke.mutate(toRevoke.id)}
      />
    </div>
  );
}

export function MembersPage() {
  const qc = useQueryClient();
  const meId = useAuth((s) => s.me?.user.id);
  const canManage = usePermission('members:manage');
  const members = useMembers();
  const roles = useRoles();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [toDeactivate, setToDeactivate] = useState<MemberDTO | null>(null);

  const update = useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: { roleId?: string; status?: 'active' | 'deactivated' };
    }) => api.patch<MemberDTO>(`/users/${id}`, body),
    onSuccess: (m, vars) => {
      toast.success(
        vars.body.status === 'deactivated'
          ? `${m.fullName} deactivated`
          : vars.body.status === 'active'
            ? `${m.fullName} reactivated`
            : `${m.fullName} is now ${m.role.name}`,
      );
      setToDeactivate(null);
      void qc.invalidateQueries({ queryKey: settingsKeys.members });
      void qc.invalidateQueries({ queryKey: settingsKeys.roles });
    },
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = members.data ?? [];
    return q
      ? list.filter((m) => m.fullName.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
      : list;
  }, [members.data, query]);

  return (
    <div>
      <SettingsSectionHeader
        title="Members"
        description="People in this workspace and the role each one has."
        actions={
          canManage && (
            <Button leftIcon={<UserPlus className="size-4" />} onClick={() => setInviteOpen(true)}>
              Invite
            </Button>
          )
        }
      />
      <div className="mb-4 max-w-sm">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search members…"
          leftIcon={<Search />}
          aria-label="Search members"
        />
      </div>
      <Card className="overflow-hidden">
        {members.isLoading ? (
          <div className="space-y-3 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 w-full rounded-xl" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState icon={<UserPlus />} title={query ? 'No members match' : 'No members yet'} />
        ) : (
          <ul className="divide-y divide-border">
            {filtered.map((m, i) => {
              const editable = canManage && !m.isOwner && m.id !== meId;
              const inactive = m.status === 'deactivated';
              return (
                <motion.li
                  key={m.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i * 0.03, 0.3) }}
                  className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap"
                >
                  <Avatar name={m.fullName} className={inactive ? 'opacity-40 grayscale' : undefined} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                      <span className={inactive ? 'text-fg-subtle line-through' : undefined}>
                        {m.fullName}
                      </span>
                      {m.id === meId && <Badge>You</Badge>}
                      {m.isOwner && <Badge tone="warning">Owner</Badge>}
                      {inactive && <Badge tone="danger">Deactivated</Badge>}
                      {!m.emailVerified && !inactive && <Badge>Unverified</Badge>}
                    </p>
                    <p className="truncate text-xs text-fg-subtle">
                      {m.email} ·{' '}
                      {m.lastLoginAt ? `active ${formatRelative(m.lastLoginAt)}` : 'never signed in'}
                    </p>
                  </div>
                  {editable ? (
                    <NativeSelect
                      aria-label={`Role for ${m.fullName}`}
                      className="h-8 w-44 text-[13px]"
                      value={m.roleId}
                      disabled={update.isPending || inactive}
                      onChange={(e) => update.mutate({ id: m.id, body: { roleId: e.target.value } })}
                    >
                      {roles.data?.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <Badge tone="primary" className="h-6 px-2 text-xs">
                      {m.role.name}
                    </Badge>
                  )}
                  {editable && (
                    <Menu>
                      <MenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.fullName}`}>
                          <Ellipsis className="size-4" />
                        </Button>
                      </MenuTrigger>
                      <MenuContent>
                        {inactive ? (
                          <MenuItem onSelect={() => update.mutate({ id: m.id, body: { status: 'active' } })}>
                            <UserCheck /> Reactivate
                          </MenuItem>
                        ) : (
                          <MenuItem danger onSelect={() => setToDeactivate(m)}>
                            <UserX /> Deactivate
                          </MenuItem>
                        )}
                      </MenuContent>
                    </Menu>
                  )}
                </motion.li>
              );
            })}
          </ul>
        )}
      </Card>
      {canManage && <PendingInvites />}
      {canManage && <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} />}
      <ConfirmDialog
        open={toDeactivate !== null}
        onOpenChange={(o) => !o && setToDeactivate(null)}
        title={`Deactivate ${toDeactivate?.fullName ?? 'member'}?`}
        description="They'll be signed out right away and can't sign in until reactivated. Their leads stay in the workspace."
        confirmLabel="Deactivate"
        loading={update.isPending}
        onConfirm={() =>
          toDeactivate && update.mutate({ id: toDeactivate.id, body: { status: 'deactivated' } })
        }
      />
    </div>
  );
}

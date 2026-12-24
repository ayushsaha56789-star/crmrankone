import { zodResolver } from '@hookform/resolvers/zod';
import { teamInputSchema, type TeamDTO, type UserRef } from '@rankone/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Crown, Pencil, Plus, Search, Trash, UsersRound } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { fadeUp, staggerContainer } from '@/components/motion/variants';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog, Drawer } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermission } from '@/hooks/usePermission';
import { api } from '@/lib/client';
import { handleFormError } from '@/lib/form';
import { settingsKeys, useMembers, useTeams } from './api';
import { SettingsSectionHeader } from './SettingsLayout';

type In = z.input<typeof teamInputSchema>;
type Out = z.output<typeof teamInputSchema>;

function AvatarStack({ people, max = 5 }: { people: UserRef[]; max?: number }) {
  return (
    <div className="flex -space-x-2">
      {people.slice(0, max).map((p) => (
        <Avatar key={p.id} name={p.fullName} size="sm" title={p.fullName} />
      ))}
      {people.length > max && (
        <span className="flex size-6 items-center justify-center rounded-full bg-surface-3 text-[10px] font-medium text-fg-muted ring-2 ring-surface">
          +{people.length - max}
        </span>
      )}
    </div>
  );
}

function PeoplePicker({
  value,
  onChange,
  label,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  label: string;
}) {
  const members = useMembers();
  const [q, setQ] = useState('');
  const list = (members.data ?? []).filter(
    (m) => m.status === 'active' && (m.fullName + m.email).toLowerCase().includes(q.toLowerCase()),
  );
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <div className="rounded-xl border border-border">
      <div className="border-b border-border p-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`Search ${label.toLowerCase()}…`}
          leftIcon={<Search />}
          className="h-8"
          aria-label={`Search ${label}`}
        />
      </div>
      <ul className="max-h-52 overflow-y-auto p-1">
        {list.map((m) => (
          <li key={m.id}>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2">
              <Checkbox
                checked={value.includes(m.id)}
                onCheckedChange={() => toggle(m.id)}
                label={`${label}: ${m.fullName}`}
              />
              <Avatar name={m.fullName} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{m.fullName}</span>
                <span className="block truncate text-xs text-fg-subtle">{m.email}</span>
              </span>
            </label>
          </li>
        ))}
        {list.length === 0 && (
          <li className="px-2 py-4 text-center text-xs text-fg-subtle">No members found</li>
        )}
      </ul>
    </div>
  );
}

function TeamDrawer({
  open,
  team,
  onOpenChange,
}: {
  open: boolean;
  team: TeamDTO | null;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    formState: { errors },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(teamInputSchema),
    defaultValues: { name: '', description: '', managerIds: [], memberIds: [] },
  });

  useEffect(() => {
    if (open)
      reset({
        name: team?.name ?? '',
        description: team?.description ?? '',
        managerIds: team?.managers.map((m) => m.id) ?? [],
        memberIds: team?.members.map((m) => m.id) ?? [],
      });
  }, [open, team, reset]);

  const save = useMutation({
    mutationFn: (body: Out) =>
      team ? api.patch<TeamDTO>(`/teams/${team.id}`, body) : api.post<TeamDTO>('/teams', body),
    onSuccess: (t) => {
      toast.success(team ? `${t.name} updated` : `${t.name} created`);
      void qc.invalidateQueries({ queryKey: settingsKeys.teams });
      onOpenChange(false);
    },
    onError: (error) => handleFormError(error, setError, ['name', 'description', 'managerIds', 'memberIds']),
  });

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={team ? `Edit ${team.name}` : 'New team'}
      description="Managers with a team-scoped role see the records of everyone in their teams."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="team-form" loading={save.isPending}>
            {team ? 'Save team' : 'Create team'}
          </Button>
        </>
      }
    >
      <form id="team-form" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate className="space-y-5">
        <Field label="Team name" htmlFor="team-name" error={errors.name?.message}>
          <Input id="team-name" autoFocus aria-invalid={!!errors.name} {...register('name')} />
        </Field>
        <Field label="Description" htmlFor="team-desc" error={errors.description?.message} optional>
          <Textarea id="team-desc" rows={2} className="min-h-16" {...register('description')} />
        </Field>
        <Field label="Managers" error={errors.managerIds?.message}>
          <Controller
            control={control}
            name="managerIds"
            render={({ field }) => (
              <PeoplePicker label="Managers" value={field.value ?? []} onChange={field.onChange} />
            )}
          />
        </Field>
        <Field label="Members" error={errors.memberIds?.message}>
          <Controller
            control={control}
            name="memberIds"
            render={({ field }) => (
              <PeoplePicker label="Members" value={field.value ?? []} onChange={field.onChange} />
            )}
          />
        </Field>
      </form>
    </Drawer>
  );
}

export function TeamsPage() {
  const qc = useQueryClient();
  const teams = useTeams();
  const canManage = usePermission('teams:manage');
  const [editing, setEditing] = useState<{ open: boolean; team: TeamDTO | null }>({
    open: false,
    team: null,
  });
  const [toDelete, setToDelete] = useState<TeamDTO | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/teams/${id}`),
    onSuccess: () => {
      toast.success('Team deleted');
      setToDelete(null);
      void qc.invalidateQueries({ queryKey: settingsKeys.teams });
    },
  });

  return (
    <div>
      <SettingsSectionHeader
        title="Teams"
        description="Group people so team managers can see and coach their team's pipeline."
        actions={
          canManage && (
            <Button
              leftIcon={<Plus className="size-4" />}
              onClick={() => setEditing({ open: true, team: null })}
            >
              New team
            </Button>
          )
        }
      />
      {teams.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-36 rounded-2xl" />
          ))}
        </div>
      ) : !teams.data?.length ? (
        <Card>
          <EmptyState
            icon={<UsersRound />}
            title="No teams yet"
            description="Create a team, add a manager and members. Team managers with a team-scoped role then see their team's records."
            action={
              canManage && (
                <Button
                  leftIcon={<Plus className="size-4" />}
                  onClick={() => setEditing({ open: true, team: null })}
                >
                  Create a team
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate="show"
          className="grid gap-3 sm:grid-cols-2"
        >
          {teams.data.map((t) => (
            <motion.div key={t.id} variants={fadeUp} whileHover={{ y: -2 }}>
              <Card className="flex h-full flex-col p-4 transition-shadow hover:shadow-lift">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{t.name}</p>
                    <p className="line-clamp-2 text-xs text-fg-muted">{t.description ?? 'No description'}</p>
                  </div>
                  {canManage && (
                    <div className="flex shrink-0 gap-1">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Edit ${t.name}`}
                        onClick={() => setEditing({ open: true, team: t })}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Delete ${t.name}`}
                        onClick={() => setToDelete(t)}
                      >
                        <Trash className="size-3.5 text-danger" />
                      </Button>
                    </div>
                  )}
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-fg-subtle">
                  <div className="flex items-center gap-2">
                    <Crown className="size-3.5 text-warning" />
                    {t.managers.length ? <AvatarStack people={t.managers} max={3} /> : 'No manager'}
                  </div>
                  <div className="flex items-center gap-2">
                    {t.members.length ? <AvatarStack people={t.members} /> : null}
                    <span className="tabular">
                      {t.members.length} member{t.members.length === 1 ? '' : 's'}
                    </span>
                  </div>
                </div>
              </Card>
            </motion.div>
          ))}
        </motion.div>
      )}
      {canManage && (
        <TeamDrawer
          open={editing.open}
          team={editing.team}
          onOpenChange={(open) => setEditing((s) => ({ ...s, open }))}
        />
      )}
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete ${toDelete?.name ?? 'team'}?`}
        description="Members stay in the workspace; only the grouping is removed."
        confirmLabel="Delete team"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
    </div>
  );
}

import { zodResolver } from '@hookform/resolvers/zod';
import {
  DATA_SCOPES,
  PERMISSION_GROUPS,
  roleInputSchema,
  type DataScope,
  type Permission,
  type RoleDTO,
} from '@rankone/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Building, Lock, Pencil, Plus, ShieldCheck, Trash, UserRound, Users } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { fadeUp, staggerContainer } from '@/components/motion/variants';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog, Drawer } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermission } from '@/hooks/usePermission';
import { api } from '@/lib/client';
import { handleFormError } from '@/lib/form';
import { cn } from '@/lib/utils';
import { settingsKeys, useRoles } from './api';
import { SettingsSectionHeader } from './SettingsLayout';

type In = z.input<typeof roleInputSchema>;
type Out = z.output<typeof roleInputSchema>;

const SCOPES: Record<DataScope, { label: string; description: string; icon: ReactNode }> = {
  own: {
    label: 'Own records',
    description: 'Records they own or created',
    icon: <UserRound className="size-4" />,
  },
  team: {
    label: 'Team records',
    description: 'Their own plus their teams’ records',
    icon: <Users className="size-4" />,
  },
  org: {
    label: 'Whole workspace',
    description: 'Every record in the workspace',
    icon: <Building className="size-4" />,
  },
};

function PermissionMatrix({
  value,
  onChange,
  readOnly,
}: {
  value: Permission[];
  onChange: (v: Permission[]) => void;
  readOnly: boolean;
}) {
  const set = new Set(value);
  const toggle = (p: Permission) => {
    const next = new Set(set);
    if (next.has(p)) next.delete(p);
    else next.add(p);
    onChange([...next]);
  };
  const toggleGroup = (items: Permission[], on: boolean) => {
    const next = new Set(set);
    items.forEach((p) => (on ? next.add(p) : next.delete(p)));
    onChange([...next]);
  };

  return (
    <div className="space-y-3">
      {PERMISSION_GROUPS.map((group) => {
        const keys = group.items.map((i) => i.key);
        const count = keys.filter((k) => set.has(k)).length;
        const state = count === 0 ? false : count === keys.length ? true : 'indeterminate';
        return (
          <div key={group.key} className="overflow-hidden rounded-xl border border-border">
            <div className="flex items-center gap-3 bg-surface-2/60 px-3 py-2.5">
              <Checkbox
                checked={state}
                onCheckedChange={(on) => toggleGroup(keys, on)}
                label={`All ${group.label} permissions`}
                disabled={readOnly}
              />
              <span className="flex-1 text-sm font-medium">{group.label}</span>
              <span className="font-mono text-xs text-fg-subtle tabular">
                {count}/{keys.length}
              </span>
            </div>
            <ul className="divide-y divide-border">
              {group.items.map((item) => (
                <li key={item.key}>
                  <label
                    className={cn(
                      'flex items-start gap-3 px-3 py-2.5',
                      !readOnly && 'cursor-pointer hover:bg-surface-2/40',
                    )}
                  >
                    <Checkbox
                      checked={set.has(item.key)}
                      onCheckedChange={() => toggle(item.key)}
                      label={item.label}
                      disabled={readOnly}
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm">{item.label}</span>
                      <span className="block text-xs text-fg-subtle">{item.description}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function ScopePicker({
  value,
  onChange,
  readOnly,
}: {
  value: DataScope;
  onChange: (v: DataScope) => void;
  readOnly: boolean;
}) {
  return (
    <div role="radiogroup" aria-label="Data scope" className="grid gap-2 sm:grid-cols-3">
      {DATA_SCOPES.map((scope) => {
        const active = value === scope;
        const s = SCOPES[scope];
        return (
          <button
            key={scope}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={readOnly}
            onClick={() => onChange(scope)}
            className={cn(
              'relative rounded-xl border p-3 text-left transition-colors disabled:cursor-default',
              active ? 'border-primary' : 'border-border hover:border-border-strong',
            )}
          >
            {active && (
              <motion.span
                layoutId="scope-active"
                className="absolute inset-0 rounded-xl bg-primary-soft/60 ring-2 ring-primary/20"
                transition={{ type: 'spring', stiffness: 450, damping: 36 }}
              />
            )}
            <span className="relative flex items-center gap-2 text-sm font-medium">
              <span className={active ? 'text-primary' : 'text-fg-subtle'}>{s.icon}</span>
              {s.label}
            </span>
            <span className="relative mt-1 block text-xs text-fg-subtle">{s.description}</span>
          </button>
        );
      })}
    </div>
  );
}

function RoleDrawer({
  open,
  role,
  onOpenChange,
}: {
  open: boolean;
  role: RoleDTO | null;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const canManage = usePermission('roles:manage');
  const readOnly = !canManage || Boolean(role?.isSystem);
  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    formState: { errors },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(roleInputSchema),
    defaultValues: { name: '', description: '', permissions: [], dataScope: 'own' },
  });

  useEffect(() => {
    if (open)
      reset({
        name: role?.name ?? '',
        description: role?.description ?? '',
        permissions: role?.permissions ?? [
          'leads:view',
          'leads:create',
          'leads:update',
          'tasks:view',
          'tasks:manage',
        ],
        dataScope: role?.dataScope ?? 'own',
      });
  }, [open, role, reset]);

  const save = useMutation({
    mutationFn: (body: Out) =>
      role ? api.patch<RoleDTO>(`/roles/${role.id}`, body) : api.post<RoleDTO>('/roles', body),
    onSuccess: (r) => {
      toast.success(role ? `${r.name} updated` : `${r.name} created`);
      void qc.invalidateQueries({ queryKey: settingsKeys.roles });
      onOpenChange(false);
    },
    onError: (error) => handleFormError(error, setError, ['name', 'description', 'permissions', 'dataScope']),
  });

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={role ? (readOnly ? role.name : `Edit ${role.name}`) : 'New role'}
      description={
        role?.isSystem
          ? 'System roles are built in and read-only. Create a custom role to tailor access.'
          : 'Choose what this role can do and which records it can see.'
      }
      className="max-w-2xl"
      footer={
        readOnly ? (
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" form="role-form" loading={save.isPending}>
              {role ? 'Save role' : 'Create role'}
            </Button>
          </>
        )
      }
    >
      <form id="role-form" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate className="space-y-6">
        <div className="grid gap-4">
          <Field label="Name" htmlFor="role-name" error={errors.name?.message}>
            <Input id="role-name" disabled={readOnly} aria-invalid={!!errors.name} {...register('name')} />
          </Field>
          <Field label="Description" htmlFor="role-desc" error={errors.description?.message} optional>
            <Textarea
              id="role-desc"
              rows={2}
              disabled={readOnly}
              className="min-h-16"
              {...register('description')}
            />
          </Field>
        </div>
        <Field label="Data scope" error={errors.dataScope?.message}>
          <Controller
            control={control}
            name="dataScope"
            render={({ field }) => (
              <ScopePicker value={field.value} onChange={field.onChange} readOnly={readOnly} />
            )}
          />
        </Field>
        <Field label="Permissions" error={errors.permissions?.message}>
          <Controller
            control={control}
            name="permissions"
            render={({ field }) => (
              <PermissionMatrix value={field.value} onChange={field.onChange} readOnly={readOnly} />
            )}
          />
        </Field>
      </form>
    </Drawer>
  );
}

function RoleCard({
  role,
  canManage,
  onEdit,
  onDelete,
}: {
  role: RoleDTO;
  canManage: boolean;
  onEdit: (role: RoleDTO) => void;
  onDelete: (role: RoleDTO) => void;
}) {
  return (
    <motion.div variants={fadeUp} whileHover={{ y: -2 }}>
      <Card className="group flex h-full flex-col p-4 transition-shadow hover:shadow-lift">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
              {role.isSystem ? <Lock className="size-4" /> : <ShieldCheck className="size-4" />}
            </span>
            <div>
              <p className="text-sm font-semibold">{role.name}</p>
              <p className="text-xs text-fg-subtle">{SCOPES[role.dataScope].label}</p>
            </div>
          </div>
          {role.isSystem ? <Badge>System</Badge> : <Badge tone="primary">Custom</Badge>}
        </div>
        <p className="mt-3 line-clamp-2 flex-1 text-xs text-fg-muted">
          {role.description ?? 'No description'}
        </p>
        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs text-fg-subtle tabular">
            {role.permissions.length} permissions · {role.memberCount ?? 0} member
            {role.memberCount === 1 ? '' : 's'}
          </span>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={role.isSystem || !canManage ? `View ${role.name}` : `Edit ${role.name}`}
              onClick={() => onEdit(role)}
            >
              <Pencil className="size-3.5" />
            </Button>
            {!role.isSystem && canManage && (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Delete ${role.name}`}
                onClick={() => onDelete(role)}
              >
                <Trash className="size-3.5 text-danger" />
              </Button>
            )}
          </div>
        </div>
      </Card>
    </motion.div>
  );
}

export function RolesPage() {
  const qc = useQueryClient();
  const roles = useRoles();
  const canManage = usePermission('roles:manage');
  const [editing, setEditing] = useState<{ open: boolean; role: RoleDTO | null }>({
    open: false,
    role: null,
  });
  const [toDelete, setToDelete] = useState<RoleDTO | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/roles/${id}`),
    onSuccess: () => {
      toast.success('Role deleted');
      setToDelete(null);
      void qc.invalidateQueries({ queryKey: settingsKeys.roles });
    },
    onError: (error) => {
      setToDelete(null);
      toast.error(error.message);
    },
  });

  const system = roles.data?.filter((r) => r.isSystem) ?? [];
  const custom = roles.data?.filter((r) => !r.isSystem) ?? [];

  return (
    <div>
      <SettingsSectionHeader
        title="Roles & permissions"
        description="Roles decide what people can do. Data scope decides which records they see."
        actions={
          canManage && (
            <Button
              leftIcon={<Plus className="size-4" />}
              onClick={() => setEditing({ open: true, role: null })}
            >
              New role
            </Button>
          )
        }
      />
      {roles.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-36 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {custom.length > 0 && (
            <section>
              <h3 className="mb-3 text-sm font-semibold">Custom roles</h3>
              <motion.div
                variants={staggerContainer}
                initial="hidden"
                animate="show"
                className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
              >
                {custom.map((r) => (
                  <RoleCard
                    key={r.id}
                    role={r}
                    canManage={canManage}
                    onEdit={(role) => setEditing({ open: true, role })}
                    onDelete={setToDelete}
                  />
                ))}
              </motion.div>
            </section>
          )}
          <section>
            <h3 className="mb-3 text-sm font-semibold">Built-in roles</h3>
            <motion.div
              variants={staggerContainer}
              initial="hidden"
              animate="show"
              className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
            >
              {system.map((r) => (
                <RoleCard
                  key={r.id}
                  role={r}
                  canManage={canManage}
                  onEdit={(role) => setEditing({ open: true, role })}
                  onDelete={setToDelete}
                />
              ))}
            </motion.div>
          </section>
        </div>
      )}
      <RoleDrawer
        open={editing.open}
        role={editing.role}
        onOpenChange={(open) => setEditing((s) => ({ ...s, open }))}
      />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete the ${toDelete?.name ?? ''} role?`}
        description="Roles that members still use can't be deleted. Move those members to another role first."
        confirmLabel="Delete role"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
    </div>
  );
}

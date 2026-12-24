import { zodResolver } from '@hookform/resolvers/zod';
import { changePasswordSchema, type SessionDTO } from '@rankone/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Laptop, LogOut, Monitor, Smartphone } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { PasswordInput } from '@/features/auth/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { PasswordStrength } from '@/components/ui/password-strength';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/client';
import { handleFormError } from '@/lib/form';
import { formatDateTime, formatRelative } from '@/lib/utils';
import { settingsKeys, useSessions } from './api';
import { SettingsSectionHeader } from './SettingsLayout';

type In = z.input<typeof changePasswordSchema>;
type Out = z.output<typeof changePasswordSchema>;

function ChangePassword() {
  const qc = useQueryClient();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    control,
    formState: { errors },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  const newPassword = useWatch({ control, name: 'newPassword' }) ?? '';

  const change = useMutation({
    mutationFn: (body: Out) => api.post('/auth/change-password', body),
    onSuccess: () => {
      reset();
      toast.success('Password changed', { description: 'Other devices have been signed out.' });
      void qc.invalidateQueries({ queryKey: settingsKeys.sessions });
    },
    onError: (error) => handleFormError(error, setError, ['currentPassword', 'newPassword']),
  });

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Change password</CardTitle>
          <CardDescription>Changing your password signs you out everywhere else.</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit((v) => change.mutate(v))} noValidate className="grid gap-4 sm:max-w-md">
          <Field label="Current password" htmlFor="cur-pw" error={errors.currentPassword?.message}>
            <PasswordInput
              id="cur-pw"
              autoComplete="current-password"
              aria-invalid={!!errors.currentPassword}
              {...register('currentPassword')}
            />
          </Field>
          <Field label="New password" htmlFor="new-pw" error={errors.newPassword?.message}>
            <PasswordInput
              id="new-pw"
              autoComplete="new-password"
              aria-invalid={!!errors.newPassword}
              {...register('newPassword')}
            />
          </Field>
          <PasswordStrength password={newPassword} />
          <div>
            <Button type="submit" loading={change.isPending}>
              Update password
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function deviceIcon(s: SessionDTO) {
  if (/android|ios|iphone|ipad/i.test(s.os)) return <Smartphone className="size-4" />;
  if (/mac|windows|linux|chrome ?os/i.test(s.os)) return <Laptop className="size-4" />;
  return <Monitor className="size-4" />;
}

function Sessions() {
  const qc = useQueryClient();
  const sessions = useSessions();
  const [confirmAll, setConfirmAll] = useState(false);

  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/auth/sessions/${id}`),
    onSuccess: () => {
      toast.success('Session signed out');
      void qc.invalidateQueries({ queryKey: settingsKeys.sessions });
    },
  });
  const revokeOthers = useMutation({
    mutationFn: () => api.del('/auth/sessions'),
    onSuccess: () => {
      setConfirmAll(false);
      toast.success('Signed out of all other devices');
      void qc.invalidateQueries({ queryKey: settingsKeys.sessions });
    },
  });

  const others = sessions.data?.filter((s) => !s.current).length ?? 0;

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Active sessions</CardTitle>
          <CardDescription>
            Devices signed in to your account. Sign out any you don't recognise.
          </CardDescription>
        </div>
        {others > 0 && (
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<LogOut className="size-3.5" />}
            onClick={() => setConfirmAll(true)}
          >
            Sign out others
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {sessions.isLoading ? (
          <div className="space-y-3">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-14 w-full rounded-xl" />
            ))}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            <AnimatePresence initial={false}>
              {sessions.data?.map((s) => (
                <motion.li
                  key={s.id}
                  layout
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, height: 0 }}
                  className="flex items-center gap-3 py-3"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-fg-muted">
                    {deviceIcon(s)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium">
                      {s.browser} on {s.os}
                      {s.current && <Badge tone="success">This device</Badge>}
                    </p>
                    <p
                      className="truncate text-xs text-fg-subtle"
                      title={`Signed in ${formatDateTime(s.createdAt)}`}
                    >
                      {s.ip ?? 'Unknown location'} · Active {formatRelative(s.lastUsedAt)}
                    </p>
                  </div>
                  {!s.current && (
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={revoke.isPending && revoke.variables === s.id}
                      onClick={() => revoke.mutate(s.id)}
                    >
                      Sign out
                    </Button>
                  )}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        title="Sign out of all other devices?"
        description="Everyone using your account on another device will need to sign in again."
        confirmLabel="Sign out others"
        loading={revokeOthers.isPending}
        onConfirm={() => revokeOthers.mutate()}
      />
    </Card>
  );
}

export function SecurityPage() {
  return (
    <div>
      <SettingsSectionHeader title="Security" description="Password and signed-in devices." />
      <div className="space-y-6">
        <ChangePassword />
        <Sessions />
      </div>
    </div>
  );
}

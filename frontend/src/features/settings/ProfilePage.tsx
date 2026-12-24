import { zodResolver } from '@hookform/resolvers/zod';
import { updateProfileSchema, type UserDTO } from '@rankone/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { useAuth } from '@/lib/auth-store';
import { api } from '@/lib/client';
import { handleFormError } from '@/lib/form';
import { SettingsSectionHeader } from './SettingsLayout';

type In = z.input<typeof updateProfileSchema>;
type Out = z.output<typeof updateProfileSchema>;

export function timeZones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return ['UTC'];
  }
}

export function ProfilePage() {
  const me = useAuth((s) => s.me);
  const patchMe = useAuth((s) => s.patchMe);
  const zones = useMemo(() => timeZones(), []);
  const user = me?.user;

  const form = useForm<In, unknown, Out>({ resolver: zodResolver(updateProfileSchema) });
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = form;

  useEffect(() => {
    if (user)
      reset({
        firstName: user.firstName,
        lastName: user.lastName,
        title: user.title ?? '',
        phone: user.phone ?? '',
        timezone: user.timezone,
      });
  }, [user, reset]);

  const save = useMutation({
    mutationFn: (body: Out) => api.patch<UserDTO>('/users/me', body),
    onSuccess: (updated) => {
      patchMe((m) => ({ ...m, user: updated }));
      toast.success('Profile saved');
    },
    onError: (error) =>
      handleFormError(error, setError, ['firstName', 'lastName', 'title', 'phone', 'timezone']),
  });

  if (!me || !user) return null;

  return (
    <div>
      <SettingsSectionHeader title="Profile" description="How you appear to your teammates." />
      <Card>
        <CardContent className="flex items-center gap-4 border-b border-border">
          <Avatar name={user.fullName} size="xl" />
          <div className="min-w-0">
            <p className="truncate text-base font-semibold">{user.fullName}</p>
            <p className="truncate text-sm text-fg-muted">{user.email}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <Badge tone="primary">{me.role.name}</Badge>
              {user.isOwner && <Badge tone="warning">Owner</Badge>}
              <Badge tone={user.emailVerified ? 'success' : 'neutral'}>
                {user.emailVerified ? 'Email verified' : 'Email not verified'}
              </Badge>
            </div>
          </div>
        </CardContent>
        <CardContent>
          <form
            onSubmit={handleSubmit((v) => save.mutate(v))}
            noValidate
            className="grid gap-4 sm:grid-cols-2"
          >
            <Field label="First name" htmlFor="p-first" error={errors.firstName?.message}>
              <Input
                id="p-first"
                autoComplete="given-name"
                aria-invalid={!!errors.firstName}
                {...register('firstName')}
              />
            </Field>
            <Field label="Last name" htmlFor="p-last" error={errors.lastName?.message}>
              <Input
                id="p-last"
                autoComplete="family-name"
                aria-invalid={!!errors.lastName}
                {...register('lastName')}
              />
            </Field>
            <Field label="Job title" htmlFor="p-title" error={errors.title?.message} optional>
              <Input id="p-title" autoComplete="organization-title" {...register('title')} />
            </Field>
            <Field label="Phone" htmlFor="p-phone" error={errors.phone?.message} optional>
              <Input id="p-phone" type="tel" autoComplete="tel" {...register('phone')} />
            </Field>
            <Field
              label="Time zone"
              htmlFor="p-tz"
              error={errors.timezone?.message}
              className="sm:col-span-2"
              hint="Used for dates in reminders and reports."
            >
              <NativeSelect
                id="p-tz"
                {...register('timezone', {
                  setValueAs: (v: unknown) => (v === '' || v == null ? null : String(v)),
                })}
              >
                <option value="">Use workspace default</option>
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {z.replace(/_/g, ' ')}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="submit" loading={save.isPending} disabled={!isDirty}>
                Save changes
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

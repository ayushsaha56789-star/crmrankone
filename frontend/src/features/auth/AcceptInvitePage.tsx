import { zodResolver } from '@hookform/resolvers/zod';
import { passwordSchema, personNameSchema, type AuthResponse, type InvitePreview } from '@rankone/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, MailX } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { buttonClasses, Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PasswordStrength } from '@/components/ui/password-strength';
import { Skeleton } from '@/components/ui/skeleton';
import { applyServerErrors } from '@/lib/form';
import { useAuth } from '@/lib/auth-store';
import { api } from '@/lib/client';
import { queryClient } from '@/lib/query-client';
import { AuthLayout } from './AuthLayout';
import { FormAlert, PasswordInput, useOneTimeToken } from './shared';

const formSchema = z.object({
  firstName: personNameSchema,
  lastName: personNameSchema,
  password: passwordSchema,
});
type In = z.input<typeof formSchema>;
type Out = z.output<typeof formSchema>;

export function AcceptInvitePage() {
  const token = useOneTimeToken();
  const navigate = useNavigate();
  const signIn = useAuth((s) => s.signIn);
  const [formError, setFormError] = useState<string | null>(null);
  const preview = useQuery({
    queryKey: ['invite-preview', token],
    queryFn: ({ signal }) =>
      api.get<InvitePreview>(`/auth/invites/${encodeURIComponent(token)}`, undefined, {
        signal,
        auth: false,
      }),
    enabled: token.length > 0,
    retry: false,
  });
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(formSchema),
    defaultValues: { firstName: '', lastName: '', password: '' },
  });
  const password = useWatch({ control, name: 'password' }) ?? '';

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const res = await api.post<AuthResponse>('/auth/accept-invite', { ...values, token }, { auth: false });
      queryClient.clear();
      signIn(res);
      toast.success(`Welcome to ${res.me.organization.name}!`);
      navigate('/dashboard', { replace: true });
    } catch (error) {
      if (!applyServerErrors(error, setError, ['firstName', 'lastName', 'password'])) {
        setFormError(error instanceof Error ? error.message : 'Could not accept the invitation');
      }
    }
  });

  if (!token || preview.isError) {
    return (
      <AuthLayout
        title="Invitation not available"
        subtitle="This invite link is invalid, expired or has already been used."
      >
        <div className="flex flex-col items-center text-center">
          <span className="mb-5 flex size-14 items-center justify-center rounded-full bg-danger-soft text-danger">
            <MailX className="size-6" />
          </span>
          <p className="text-sm text-fg-muted">Ask your workspace admin to send you a new invitation.</p>
          <Link to="/login" className={buttonClasses('secondary', 'lg', 'mt-6 w-full')}>
            Go to sign in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  if (preview.isLoading || !preview.data) {
    return (
      <AuthLayout title="Loading your invitation…">
        <div className="space-y-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      </AuthLayout>
    );
  }

  const invite = preview.data;
  return (
    <AuthLayout
      title={`Join ${invite.organizationName}`}
      subtitle={
        <>
          {invite.invitedBy ? `${invite.invitedBy} invited you` : "You've been invited"} as{' '}
          <strong className="text-fg">{invite.roleName}</strong>.
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormAlert message={formError} />
        <Field label="Email" htmlFor="invite-email">
          <Input id="invite-email" value={invite.email} readOnly disabled />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" htmlFor="firstName" error={errors.firstName?.message}>
            <Input
              id="firstName"
              autoComplete="given-name"
              autoFocus
              aria-invalid={!!errors.firstName}
              {...register('firstName')}
            />
          </Field>
          <Field label="Last name" htmlFor="lastName" error={errors.lastName?.message}>
            <Input
              id="lastName"
              autoComplete="family-name"
              aria-invalid={!!errors.lastName}
              {...register('lastName')}
            />
          </Field>
        </div>
        <Field label="Create a password" htmlFor="password" error={errors.password?.message}>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            {...register('password')}
          />
        </Field>
        <PasswordStrength password={password} />
        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={isSubmitting}
          rightIcon={<ArrowRight className="size-4" />}
        >
          Accept invitation
        </Button>
      </form>
    </AuthLayout>
  );
}

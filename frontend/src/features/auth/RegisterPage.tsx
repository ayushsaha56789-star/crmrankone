import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema, type AuthResponse } from '@rankone/shared';
import { ArrowRight, AtSign, Building } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PasswordStrength } from '@/components/ui/password-strength';
import { isApiError } from '@/lib/api';
import { applyServerErrors } from '@/lib/form';
import { useAuth } from '@/lib/auth-store';
import { api } from '@/lib/client';
import { AuthLayout } from './AuthLayout';
import { FormAlert, PasswordInput } from './shared';

type In = z.input<typeof registerSchema>;
type Out = z.output<typeof registerSchema>;

export function RegisterPage() {
  const navigate = useNavigate();
  const signIn = useAuth((s) => s.signIn);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(registerSchema),
    defaultValues: { firstName: '', lastName: '', email: '', password: '', organizationName: '' },
  });
  const password = useWatch({ control, name: 'password' }) ?? '';

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const res = await api.post<AuthResponse>('/auth/register', values, { auth: false });
      signIn(res);
      toast.success(`Welcome to RankOne, ${res.me.user.firstName}!`, {
        description: 'We sent a link to confirm your email.',
      });
      navigate('/dashboard', { replace: true });
    } catch (error) {
      if (isApiError(error) && error.code === 'CONFLICT') {
        setError('email', { message: error.message || 'An account with this email already exists' });
        return;
      }
      if (
        !applyServerErrors(error, setError, [
          'firstName',
          'lastName',
          'email',
          'password',
          'organizationName',
        ])
      ) {
        setFormError(error instanceof Error ? error.message : 'Sign up failed');
      }
    }
  });

  return (
    <AuthLayout
      title="Create your workspace"
      subtitle="Free for up to 3 teammates. No card required."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormAlert message={formError} />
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
        <Field label="Work email" htmlFor="email" error={errors.email?.message}>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            leftIcon={<AtSign />}
            placeholder="you@company.com"
            aria-invalid={!!errors.email}
            {...register('email')}
          />
        </Field>
        <Field
          label="Password"
          htmlFor="password"
          error={errors.password?.message}
          hint="At least 10 characters with a letter and a number."
        >
          <PasswordInput
            id="password"
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            {...register('password')}
          />
        </Field>
        <PasswordStrength password={password} />
        <Field label="Workspace name" htmlFor="organizationName" error={errors.organizationName?.message}>
          <Input
            id="organizationName"
            autoComplete="organization"
            leftIcon={<Building />}
            placeholder="Acme Inc."
            aria-invalid={!!errors.organizationName}
            {...register('organizationName')}
          />
        </Field>
        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={isSubmitting}
          rightIcon={<ArrowRight className="size-4" />}
        >
          Create workspace
        </Button>
      </form>
    </AuthLayout>
  );
}

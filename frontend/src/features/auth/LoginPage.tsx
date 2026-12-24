import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type AuthResponse } from '@rankone/shared';
import { ArrowRight, AtSign } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { safeNext } from '@/components/auth/guards';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { applyServerErrors } from '@/lib/form';
import { useAuth } from '@/lib/auth-store';
import { api } from '@/lib/client';
import { AuthLayout } from './AuthLayout';
import { FormAlert, PasswordInput } from './shared';

type Input_ = z.input<typeof loginSchema>;
type Output = z.output<typeof loginSchema>;

export function LoginPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const signIn = useAuth((s) => s.signIn);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Input_, unknown, Output>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const res = await api.post<AuthResponse>('/auth/login', values, { auth: false });
      signIn(res);
      navigate(safeNext(params.get('next')), { replace: true });
    } catch (error) {
      if (!applyServerErrors(error, setError, ['email', 'password'])) {
        setFormError(error instanceof Error ? error.message : 'Sign in failed');
      }
    }
  });

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to your RankOne workspace."
      footer={
        <>
          New to RankOne?{' '}
          <Link to="/register" className="font-medium text-primary hover:underline">
            Create a workspace
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormAlert message={formError} />
        <Field label="Work email" htmlFor="email" error={errors.email?.message}>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            autoFocus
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
          labelAction={
            <Link to="/forgot-password" className="text-xs font-medium text-primary hover:underline">
              Forgot password?
            </Link>
          }
        >
          <PasswordInput
            id="password"
            autoComplete="current-password"
            aria-invalid={!!errors.password}
            {...register('password')}
          />
        </Field>
        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={isSubmitting}
          rightIcon={<ArrowRight className="size-4" />}
        >
          Sign in
        </Button>
      </form>
    </AuthLayout>
  );
}

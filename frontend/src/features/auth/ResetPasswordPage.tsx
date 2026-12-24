import { zodResolver } from '@hookform/resolvers/zod';
import { passwordSchema } from '@rankone/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link } from 'react-router';
import { z } from 'zod';
import { Button, buttonClasses } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { PasswordStrength } from '@/components/ui/password-strength';
import { applyServerErrors } from '@/lib/form';
import { api } from '@/lib/client';
import { AuthLayout } from './AuthLayout';
import { FormAlert, PasswordInput, SuccessMark, useOneTimeToken } from './shared';

const formSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: "Passwords don't match" });

type In = z.input<typeof formSchema>;
type Out = z.output<typeof formSchema>;

export function ResetPasswordPage() {
  const token = useOneTimeToken();
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(formSchema),
    defaultValues: { password: '', confirm: '' },
  });
  const password = useWatch({ control, name: 'password' }) ?? '';

  const onSubmit = handleSubmit(async ({ password: newPassword }) => {
    setFormError(null);
    try {
      await api.post('/auth/reset-password', { token, password: newPassword }, { auth: false });
      setDone(true);
    } catch (error) {
      if (!applyServerErrors(error, setError, ['password'])) {
        setFormError(error instanceof Error ? error.message : 'This reset link is invalid or has expired.');
      }
    }
  });

  if (!token) {
    return (
      <AuthLayout
        title="Link is missing"
        subtitle="Open the reset link from your email, or request a new one."
      >
        <Link to="/forgot-password" className={buttonClasses('primary', 'lg', 'w-full')}>
          Request a new link
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={done ? 'Password updated' : 'Choose a new password'}
      subtitle={done ? undefined : 'You will be signed out on every other device.'}
    >
      <AnimatePresence mode="wait">
        {done ? (
          <motion.div key="done" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center">
            <SuccessMark />
            <p className="text-sm text-fg-muted">
              Your password has been changed. Sign in with your new password.
            </p>
            <Link to="/login" className={buttonClasses('primary', 'lg', 'mt-6 w-full')}>
              Sign in
            </Link>
          </motion.div>
        ) : (
          <motion.form key="form" exit={{ opacity: 0 }} onSubmit={onSubmit} noValidate className="space-y-4">
            <FormAlert message={formError} />
            <Field label="New password" htmlFor="password" error={errors.password?.message}>
              <PasswordInput
                id="password"
                autoComplete="new-password"
                autoFocus
                aria-invalid={!!errors.password}
                {...register('password')}
              />
            </Field>
            <PasswordStrength password={password} />
            <Field label="Confirm password" htmlFor="confirm" error={errors.confirm?.message}>
              <PasswordInput
                id="confirm"
                autoComplete="new-password"
                aria-invalid={!!errors.confirm}
                {...register('confirm')}
              />
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
              Update password
            </Button>
            <p className="text-center text-xs text-fg-subtle">
              Link expired?{' '}
              <Link to="/forgot-password" className="text-primary hover:underline">
                Request a new one
              </Link>
            </p>
          </motion.form>
        )}
      </AnimatePresence>
    </AuthLayout>
  );
}

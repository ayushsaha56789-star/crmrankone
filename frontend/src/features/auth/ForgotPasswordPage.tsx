import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordSchema } from '@rankone/shared';
import { ArrowLeft, AtSign } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import type { z } from 'zod';
import { Button, buttonClasses } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { applyServerErrors } from '@/lib/form';
import { api } from '@/lib/client';
import { AuthLayout } from './AuthLayout';
import { FormAlert, SuccessMark } from './shared';

type In = z.input<typeof forgotPasswordSchema>;
type Out = z.output<typeof forgotPasswordSchema>;

export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api.post('/auth/forgot-password', values, { auth: false });
      setSentTo(values.email);
    } catch (error) {
      if (!applyServerErrors(error, setError, ['email']))
        setFormError(error instanceof Error ? error.message : 'Request failed');
    }
  });

  const back = (
    <Link to="/login" className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline">
      <ArrowLeft className="size-3.5" /> Back to sign in
    </Link>
  );

  return (
    <AuthLayout
      title={sentTo ? 'Check your inbox' : 'Reset your password'}
      subtitle={sentTo ? undefined : "Enter your email and we'll send you a reset link."}
      footer={back}
    >
      <AnimatePresence mode="wait">
        {sentTo ? (
          <motion.div key="sent" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center">
            <SuccessMark />
            <p className="text-sm text-fg-muted">
              If an account exists for <strong className="text-fg">{sentTo}</strong>, a reset link is on its
              way. It expires in 30 minutes.
            </p>
            <Link to="/login" className={buttonClasses('secondary', 'lg', 'mt-6 w-full')}>
              Return to sign in
            </Link>
          </motion.div>
        ) : (
          <motion.form key="form" exit={{ opacity: 0 }} onSubmit={onSubmit} noValidate className="space-y-4">
            <FormAlert message={formError} />
            <Field label="Work email" htmlFor="email" error={errors.email?.message}>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                autoFocus
                leftIcon={<AtSign />}
                aria-invalid={!!errors.email}
                {...register('email')}
              />
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
              Send reset link
            </Button>
          </motion.form>
        )}
      </AnimatePresence>
    </AuthLayout>
  );
}

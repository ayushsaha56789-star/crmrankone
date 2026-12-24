import { CircleX } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { buttonClasses } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/lib/auth-store';
import { api } from '@/lib/client';
import { AuthLayout } from './AuthLayout';
import { SuccessMark, useOneTimeToken } from './shared';

type State = { kind: 'pending' } | { kind: 'done' } | { kind: 'error'; message: string };

export function VerifyEmailPage() {
  const token = useOneTimeToken();
  const status = useAuth((s) => s.status);
  const [state, setState] = useState<State>(
    token ? { kind: 'pending' } : { kind: 'error', message: 'This verification link is incomplete.' },
  );
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api
      .post('/auth/verify-email', { token }, { auth: false })
      .then(() => {
        setState({ kind: 'done' });
        useAuth.getState().patchMe((me) => ({ ...me, user: { ...me.user, emailVerified: true } }));
      })
      .catch((error: unknown) =>
        setState({
          kind: 'error',
          message: error instanceof Error ? error.message : 'This link is invalid or has expired.',
        }),
      );
  }, [token]);

  const next = status === 'authenticated' ? '/dashboard' : '/login';

  return (
    <AuthLayout
      title={
        state.kind === 'done'
          ? 'Email confirmed'
          : state.kind === 'error'
            ? "We couldn't confirm your email"
            : 'Confirming your email…'
      }
    >
      <div className="text-center">
        {state.kind === 'pending' && <Spinner className="mx-auto size-8 text-primary" />}
        {state.kind === 'done' && (
          <>
            <SuccessMark />
            <p className="text-sm text-fg-muted">Thanks! Your email address is verified.</p>
          </>
        )}
        {state.kind === 'error' && (
          <>
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="mx-auto mb-5 flex size-14 items-center justify-center rounded-full bg-danger-soft text-danger"
            >
              <CircleX className="size-7" />
            </motion.div>
            <p className="text-sm text-fg-muted">
              {state.message} You can request a new link from the banner in the app.
            </p>
          </>
        )}
        {state.kind !== 'pending' && (
          <Link to={next} className={buttonClasses('primary', 'lg', 'mt-6 w-full')}>
            {status === 'authenticated' ? 'Go to dashboard' : 'Sign in'}
          </Link>
        )}
      </div>
    </AuthLayout>
  );
}

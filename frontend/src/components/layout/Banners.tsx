import { useMutation } from '@tanstack/react-query';
import { Eye, MailWarning } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-store';
import { api, reloadMe } from '@/lib/client';

export function Banners() {
  const me = useAuth((s) => s.me);
  const setOrgOverride = useAuth((s) => s.setOrgOverride);
  const [sent, setSent] = useState(false);
  const resend = useMutation({
    mutationFn: () => api.post('/auth/resend-verification'),
    onSuccess: () => {
      setSent(true);
      toast.success('Verification email sent. Check your inbox.');
    },
    onError: (e) => toast.error(e.message),
  });

  if (!me) return null;
  const showVerify = !me.user.emailVerified;

  return (
    <AnimatePresence initial={false}>
      {me.impersonating && (
        <motion.div
          key="impersonating"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          className="overflow-hidden bg-warning text-white"
        >
          <div className="flex items-center justify-center gap-3 px-4 py-1.5 text-[13px]">
            <Eye className="size-4" />
            <span>
              Viewing <strong>{me.organization.name}</strong> as a platform admin. Actions are audited.
            </span>
            <button
              type="button"
              className="rounded-md bg-white/20 px-2 py-0.5 font-medium hover:bg-white/30"
              onClick={() => {
                setOrgOverride(null);
                void reloadMe();
              }}
            >
              Exit
            </button>
          </div>
        </motion.div>
      )}
      {showVerify && (
        <motion.div
          key="verify"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          className="overflow-hidden border-b border-border bg-primary-soft"
        >
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-[13px]">
            <MailWarning className="size-4 text-primary" />
            <span>
              Confirm <strong>{me.user.email}</strong> to invite teammates and keep your account secure.
            </span>
            <Button
              size="xs"
              variant="soft"
              loading={resend.isPending}
              disabled={sent}
              onClick={() => resend.mutate()}
            >
              {sent ? 'Email sent' : 'Resend email'}
            </Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

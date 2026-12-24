import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { useEffect } from 'react';
import { RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import { UpgradeDialog } from '@/components/auth/UpgradeDialog';
import { TooltipProvider } from '@/components/ui/menu';
import { useAuth } from '@/lib/auth-store';
import { bootstrapSession } from '@/lib/client';
import { queryClient } from '@/lib/query-client';
import { useTheme } from '@/lib/theme';
import { router } from './router';
import { Splash } from './Splash';

export function App() {
  const status = useAuth((s) => s.status);
  const theme = useTheme((s) => s.resolved);

  useEffect(() => {
    void bootstrapSession();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <TooltipProvider delayDuration={300}>
          {status === 'booting' ? <Splash /> : <RouterProvider router={router} />}
          <UpgradeDialog />
          <Toaster
            theme={theme}
            position="bottom-right"
            richColors
            closeButton
            toastOptions={{ className: 'font-sans', style: { borderRadius: 14 } }}
          />
        </TooltipProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}

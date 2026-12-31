import { AnimatePresence, motion } from 'motion/react';
import { useEffect } from 'react';
import { useLocation, useOutlet } from 'react-router';
import { pageTransition } from '@/components/motion/variants';
import { CompanyFormDrawer } from '@/features/companies/CompanyFormDrawer';
import { ContactFormDrawer } from '@/features/contacts/ContactFormDrawer';
import { DealFormDrawer } from '@/features/deals/DealFormDrawer';
import { LeadFormDrawer } from '@/features/leads/LeadFormDrawer';
import { useLeadDrawer } from '@/features/leads/lead-drawer-store';
import { TaskFormDialog } from '@/features/tasks/TaskFormDialog';
import { useAuth } from '@/lib/auth-store';
import { hasPermission } from '@/lib/permissions';
import { Banners } from './Banners';
import { CommandPalette } from './CommandPalette';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export function AppShell() {
  const location = useLocation();
  const outlet = useOutlet();
  // Animate between top-level sections; sub-routes (e.g. settings tabs) animate themselves.
  const sectionKey = location.pathname.split('/')[1] ?? '';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (!hasPermission(useAuth.getState().me, 'leads:create')) return;
      e.preventDefault();
      useLeadDrawer.getState().openCreate();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop"
      >
        Skip to content
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Banners />
        <Topbar />
        <main id="main" className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={sectionKey} {...pageTransition} className="mx-auto w-full max-w-[1400px]">
              {outlet}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <CommandPalette />
      <LeadFormDrawer />
      <CompanyFormDrawer />
      <ContactFormDrawer />
      <DealFormDrawer />
      <TaskFormDialog />
    </div>
  );
}

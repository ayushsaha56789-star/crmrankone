import { Menu as MenuIcon, Plus, Search } from 'lucide-react';
import { useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { useLeadDrawer } from '@/features/leads/lead-drawer-store';
import { usePermission } from '@/hooks/usePermission';
import { useUi } from '@/lib/ui-store';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.userAgent);

export function Topbar() {
  const setPalette = useUi((s) => s.setPalette);
  const setMobileNav = useUi((s) => s.setMobileNav);
  const openCreate = useLeadDrawer((s) => s.openCreate);
  const canCreate = usePermission('leads:create');
  // The leads page has its own primary "New lead" button; don't show two.
  const onLeadsPage = useLocation().pathname === '/leads';

  return (
    <header className="glass sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border px-4 sm:px-6">
      <Button
        variant="ghost"
        size="icon-sm"
        className="lg:hidden"
        aria-label="Open navigation"
        onClick={() => setMobileNav(true)}
      >
        <MenuIcon className="size-5" />
      </Button>

      <button
        type="button"
        onClick={() => setPalette(true)}
        className="group flex h-9 w-full max-w-md items-center gap-2.5 rounded-lg border border-border bg-surface/70 px-3 text-sm text-fg-subtle shadow-soft transition hover:border-border-strong hover:text-fg-muted"
        aria-label="Search or jump to (Command K)"
      >
        <Search className="size-4" />
        <span className="flex-1 truncate text-left">Search or jump to…</span>
        <span className="hidden items-center gap-1 sm:flex">
          <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <div className="ml-auto flex items-center gap-1.5">
        {canCreate && !onLeadsPage && (
          <Button
            size="sm"
            leftIcon={<Plus className="size-4" />}
            onClick={() => openCreate()}
            className="hidden sm:inline-flex"
          >
            New lead
          </Button>
        )}
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  );
}

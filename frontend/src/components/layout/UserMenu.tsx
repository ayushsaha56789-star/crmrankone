import { LogOut, Settings, ShieldCheck, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Avatar } from '@/components/ui/avatar';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { useAuth } from '@/lib/auth-store';
import { signOut } from '@/lib/client';

export function UserMenu() {
  const me = useAuth((s) => s.me);
  const navigate = useNavigate();
  if (!me) return null;

  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="flex items-center gap-2 rounded-full p-0.5 transition hover:ring-4 hover:ring-primary/10"
        >
          <Avatar name={me.user.fullName} size="md" />
        </button>
      </MenuTrigger>
      <MenuContent className="w-64">
        <div className="flex items-center gap-3 px-2 py-2">
          <Avatar name={me.user.fullName} size="lg" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{me.user.fullName}</p>
            <p className="truncate text-xs text-fg-subtle">{me.user.email}</p>
          </div>
        </div>
        <MenuSeparator />
        <MenuLabel>
          {me.role.name} · {me.organization.name}
        </MenuLabel>
        <MenuItem onSelect={() => navigate('/settings/profile')}>
          <UserRound /> Profile
        </MenuItem>
        <MenuItem onSelect={() => navigate('/settings/security')}>
          <ShieldCheck /> Security
        </MenuItem>
        <MenuItem onSelect={() => navigate('/settings')}>
          <Settings /> Settings
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          danger
          onSelect={() => {
            void signOut().then(() => navigate('/login', { replace: true }));
          }}
        >
          <LogOut /> Sign out
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

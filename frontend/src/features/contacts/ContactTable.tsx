import type { ContactDTO } from '@rankone/shared';
import { Ellipsis, Pencil, Trash } from 'lucide-react';
import { motion } from 'motion/react';
import { Link, useNavigate } from 'react-router';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { SortHeader, type SortableColumn } from '@/components/ui/sort-header';
import { CompanyLogo } from '@/features/companies/CompanyLogo';
import { usePermission } from '@/hooks/usePermission';
import { cn, formatRelative } from '@/lib/utils';

const COLUMNS: SortableColumn[] = [
  { key: 'name', label: 'Contact', sort: 'firstName', firstDir: 'asc', className: 'min-w-60' },
  { key: 'title', label: 'Job title', sort: 'jobTitle', firstDir: 'asc', className: 'min-w-40' },
  { key: 'company', label: 'Company', className: 'min-w-44' },
  { key: 'phone', label: 'Phone', className: 'min-w-32' },
  { key: 'owner', label: 'Owner', className: 'min-w-36' },
  { key: 'tags', label: 'Tags' },
  { key: 'activity', label: 'Last activity', sort: 'lastActivityAt' },
];

export function ContactTable({
  contacts,
  loading,
  fetching,
  sortBy,
  onSort,
  onEdit,
  onDelete,
}: {
  contacts: ContactDTO[];
  loading: boolean;
  fetching: boolean;
  sortBy: string;
  onSort: (sortBy: string) => void;
  onEdit: (contact: ContactDTO) => void;
  onDelete: (contact: ContactDTO) => void;
}) {
  const navigate = useNavigate();
  const canManage = usePermission('contacts:manage');

  return (
    <div className="relative overflow-x-auto">
      {fetching && !loading && (
        <motion.div
          className="absolute inset-x-0 top-0 z-10 h-0.5 origin-left bg-primary"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: [0, 0.7, 0.9] }}
          transition={{ duration: 1.2, ease: 'easeOut' }}
        />
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs font-medium text-fg-subtle">
            {COLUMNS.map((c, i) => (
              <th
                key={c.key}
                scope="col"
                className={cn('px-3 py-2.5 font-medium whitespace-nowrap', i === 0 && 'pl-4', c.className)}
              >
                <SortHeader column={c} sortBy={sortBy} onSort={onSort} />
              </th>
            ))}
            <th className="w-12 pr-4">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: 8 }, (_, i) => (
                <tr key={i} className="border-b border-border/70">
                  <td className="py-3 pr-3 pl-4">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-8 rounded-full" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-3 w-32" />
                        <Skeleton className="h-2.5 w-24" />
                      </div>
                    </div>
                  </td>
                  {COLUMNS.slice(1).map((c) => (
                    <td key={c.key} className="px-3 py-3">
                      <Skeleton className="h-3 w-16" />
                    </td>
                  ))}
                  <td />
                </tr>
              ))
            : contacts.map((contact, i) => (
                <motion.tr
                  key={contact.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i * 0.018, 0.3), duration: 0.2 }}
                  onClick={() => navigate(`/contacts/${contact.id}`)}
                  className="group cursor-pointer border-b border-border/70 transition-colors hover:bg-surface-2/60"
                >
                  <td className="py-2.5 pr-3 pl-4">
                    <div className="flex items-center gap-3">
                      <Avatar name={contact.fullName} />
                      <div className="min-w-0">
                        <Link
                          to={`/contacts/${contact.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="block truncate font-medium text-fg hover:text-primary"
                        >
                          {contact.fullName}
                        </Link>
                        <p className="truncate text-xs text-fg-subtle">{contact.email ?? 'No email'}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    {contact.jobTitle || contact.department ? (
                      <div className="min-w-0">
                        <p className="truncate text-fg-muted">{contact.jobTitle ?? '—'}</p>
                        {contact.department && (
                          <p className="truncate text-xs text-fg-subtle">{contact.department}</p>
                        )}
                      </div>
                    ) : (
                      <span className="text-fg-subtle">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    {contact.company ? (
                      <Link
                        to={`/companies/${contact.company.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="flex max-w-52 items-center gap-2 text-fg-muted hover:text-primary"
                      >
                        <CompanyLogo name={contact.company.name} size="xs" />
                        <span className="truncate">{contact.company.name}</span>
                      </Link>
                    ) : (
                      <span className="text-fg-subtle">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-fg-muted">
                    {contact.phone ?? contact.mobile ?? <span className="text-fg-subtle">—</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    {contact.owner ? (
                      <span className="flex items-center gap-2">
                        <Avatar name={contact.owner.fullName} size="sm" />
                        <span className="truncate text-fg-muted">{contact.owner.fullName}</span>
                      </span>
                    ) : (
                      <span className="text-fg-subtle">Unassigned</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    {contact.tags.length ? (
                      <div className="flex gap-1">
                        {contact.tags.slice(0, 2).map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-surface-2 px-2 py-0.5 text-xs whitespace-nowrap text-fg-muted"
                          >
                            #{t}
                          </span>
                        ))}
                        {contact.tags.length > 2 && (
                          <span className="px-1 py-0.5 text-xs text-fg-subtle">
                            +{contact.tags.length - 2}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-fg-subtle">—</span>
                    )}
                  </td>
                  <td
                    className="px-3 py-2.5 whitespace-nowrap text-fg-muted"
                    title={contact.lastActivityAt ?? contact.updatedAt}
                  >
                    {formatRelative(contact.lastActivityAt ?? contact.updatedAt)}
                  </td>
                  <td className="pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                    {canManage && (
                      <Menu>
                        <MenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Actions for ${contact.fullName}`}
                            className="opacity-60 group-hover:opacity-100"
                          >
                            <Ellipsis className="size-4" />
                          </Button>
                        </MenuTrigger>
                        <MenuContent>
                          <MenuItem onSelect={() => onEdit(contact)}>
                            <Pencil /> Edit
                          </MenuItem>
                          <MenuSeparator />
                          <MenuItem danger onSelect={() => onDelete(contact)}>
                            <Trash /> Delete
                          </MenuItem>
                        </MenuContent>
                      </Menu>
                    )}
                  </td>
                </motion.tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}

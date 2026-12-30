import type { ContactDTO } from '@rankone/shared';
import { Ellipsis, Pencil, Trash } from 'lucide-react';
import { Link } from 'react-router';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { CompanyLogo } from '@/features/companies/CompanyLogo';
import {
  Dash,
  EmailCell,
  LocationCell,
  OwnerCell,
  PhoneCell,
  TagsCell,
  TextCell,
  TimeCell,
} from '@/features/list-layout/cells';
import { RecordTable, type CellDef } from '@/features/list-layout/RecordTable';
import { usePermission } from '@/hooks/usePermission';

const nameSkeleton = (
  <div className="flex items-center gap-3">
    <Skeleton className="size-8 rounded-full" />
    <div className="space-y-1.5">
      <Skeleton className="h-3 w-32" />
      <Skeleton className="h-2.5 w-24" />
    </div>
  </div>
);

const CELLS: Record<string, CellDef<ContactDTO>> = {
  name: {
    className: 'min-w-60',
    render: (contact) => (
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
    ),
  },
  title: {
    className: 'min-w-40',
    render: (contact) =>
      contact.jobTitle || contact.department ? (
        <div className="min-w-0">
          <p className="truncate text-fg-muted">{contact.jobTitle ?? '—'}</p>
          {contact.department && <p className="truncate text-xs text-fg-subtle">{contact.department}</p>}
        </div>
      ) : (
        <Dash />
      ),
  },
  company: {
    className: 'min-w-44',
    render: (contact) =>
      contact.company ? (
        <Link
          to={`/companies/${contact.company.id}`}
          onClick={(e) => e.stopPropagation()}
          className="flex max-w-52 items-center gap-2 text-fg-muted hover:text-primary"
        >
          <CompanyLogo name={contact.company.name} size="xs" />
          <span className="truncate">{contact.company.name}</span>
        </Link>
      ) : (
        <Dash />
      ),
  },
  phone: {
    className: 'min-w-32 whitespace-nowrap text-fg-muted',
    render: (contact) => contact.phone ?? contact.mobile ?? <Dash />,
  },
  owner: { className: 'min-w-36', render: (contact) => <OwnerCell owner={contact.owner} /> },
  tags: { render: (contact) => <TagsCell tags={contact.tags} /> },
  activity: { render: (contact) => <TimeCell iso={contact.lastActivityAt ?? contact.updatedAt} /> },
  email: { render: (contact) => <EmailCell email={contact.email} /> },
  mobile: { render: (contact) => <PhoneCell phone={contact.mobile} /> },
  department: { className: 'min-w-32', render: (contact) => <TextCell value={contact.department} /> },
  location: {
    className: 'min-w-32',
    render: (contact) => <LocationCell city={contact.city} country={contact.country} />,
  },
  created: { render: (contact) => <TimeCell iso={contact.createdAt} /> },
  updated: { render: (contact) => <TimeCell iso={contact.updatedAt} /> },
};

/** The contact list, in the columns the person picked (see the Columns menu). */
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
  const canManage = usePermission('contacts:manage');

  return (
    <RecordTable
      resource="contacts"
      records={contacts}
      loading={loading}
      fetching={fetching}
      sortBy={sortBy}
      onSort={onSort}
      cells={CELLS}
      nameSkeleton={nameSkeleton}
      href={(contact) => `/contacts/${contact.id}`}
      name={(contact) => contact.fullName}
      actions={(contact) =>
        canManage && (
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
        )
      }
    />
  );
}

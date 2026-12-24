import { ChevronLeft, ChevronRight, ScrollText } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime, formatRelative } from '@/lib/utils';
import { useAuditLogs } from './api';
import { SettingsSectionHeader } from './SettingsLayout';

function toneFor(action: string): BadgeProps['tone'] {
  if (/fail|reuse|locked|revoked|deactivat|delet/.test(action)) return 'danger';
  if (/login|accept|created|verified|join/.test(action)) return 'success';
  if (/password|role|permission|impersonat/.test(action)) return 'warning';
  return 'neutral';
}

function summarizeMeta(meta: Record<string, unknown> | null): string {
  if (!meta) return '';
  return Object.entries(meta)
    .filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object')
    .slice(0, 3)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(' · ');
}

export function AuditLogPage() {
  const [page, setPage] = useState(1);
  const logs = useAuditLogs(page);

  return (
    <div>
      <SettingsSectionHeader
        title="Audit log"
        description="Security and admin events in this workspace. Kept for one year."
      />
      <Card className="overflow-hidden">
        {logs.isLoading ? (
          <div className="space-y-3 p-4">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : !logs.data?.results.length ? (
          <EmptyState
            icon={<ScrollText />}
            title="No events yet"
            description="Sign-ins, role changes and other admin actions will appear here."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-fg-subtle">
                    <th className="px-4 py-2.5 font-medium">Event</th>
                    <th className="px-4 py-2.5 font-medium">Actor</th>
                    <th className="px-4 py-2.5 font-medium">Details</th>
                    <th className="px-4 py-2.5 font-medium">IP</th>
                    <th className="px-4 py-2.5 font-medium">When</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.data.results.map((log, i) => (
                    <motion.tr
                      key={log.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: Math.min(i * 0.015, 0.25) }}
                      className="border-b border-border/70 last:border-0"
                    >
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <Badge tone={toneFor(log.action)} className="font-mono">
                          {log.action}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5">
                        {log.actor ? (
                          <span className="flex items-center gap-2">
                            <Avatar name={log.actor.fullName} size="sm" />
                            <span className="truncate">{log.actor.fullName}</span>
                          </span>
                        ) : (
                          <span className="text-fg-subtle">System</span>
                        )}
                      </td>
                      <td
                        className="max-w-xs truncate px-4 py-2.5 text-xs text-fg-muted"
                        title={log.userAgent ?? undefined}
                      >
                        {summarizeMeta(log.meta) || '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-fg-muted">{log.ip ?? '—'}</td>
                      <td
                        className="px-4 py-2.5 whitespace-nowrap text-fg-muted"
                        title={formatDateTime(log.createdAt)}
                      >
                        {formatRelative(log.createdAt)}
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm text-fg-muted">
              <span className="tabular">
                Page {logs.data.page} of {Math.max(logs.data.totalPages, 1)} · {logs.data.totalResults} events
              </span>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="icon-sm"
                  aria-label="Previous page"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <Button
                  variant="secondary"
                  size="icon-sm"
                  aria-label="Next page"
                  disabled={page >= logs.data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

import { ExternalLink } from 'lucide-react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { fadeUp } from '@/components/motion/variants';

/** One labelled value in a record's details grid (animates in with its parent's stagger). */
export function Detail({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <motion.div variants={fadeUp} className="flex items-start gap-3 py-2.5">
      <span className="mt-0.5 text-fg-subtle [&_svg]:size-4">{icon}</span>
      <div className="min-w-0 flex-1">
        <dt className="text-xs text-fg-subtle">{label}</dt>
        <dd className="mt-0.5 truncate text-sm text-fg">
          {children ?? <span className="text-fg-subtle">—</span>}
        </dd>
      </div>
    </motion.div>
  );
}

/** Link to an external site. href is validated server-side to be http(s); rel prevents tab-nabbing. */
export function ExternalAnchor({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex items-center gap-1 text-primary hover:underline"
    >
      {children}
      <ExternalLink className="size-3" />
    </a>
  );
}

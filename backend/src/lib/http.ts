import type { Request } from 'express';

/** Escape user input before building a RegExp (prevents regex injection / ReDoS). */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 'createdAt:desc' -> { createdAt: -1, _id: -1 } (the _id tiebreaker keeps paging stable). */
export function parseSort(sortBy: string): Record<string, 1 | -1> {
  const [field, dir] = sortBy.split(':');
  const order = dir === 'asc' ? 1 : -1;
  return { [field ?? 'createdAt']: order, _id: order };
}

/** Client IP, honouring `trust proxy` (configured via TRUST_PROXY). */
export function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

export function userAgent(req: Request): string {
  return (req.get('user-agent') ?? '').slice(0, 512);
}

/** Tiny, dependency-free UA summary for the "active sessions" screen. */
export function describeUserAgent(ua: string): { browser: string; os: string } {
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : /RankOneMobile/i.test(ua)
              ? 'RankOne app'
              : ua
                ? 'Other'
                : 'Unknown';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iOS/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Unknown';
  return { browser, os };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

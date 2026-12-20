export function timeAgo(date) {
  if (!date) return '';
  const seconds = Math.round((Date.now() - new Date(date).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** For a moment in the future: "within an hour", "in 5 hours", "in 6 days" */
export function timeLeft(date) {
  const hours = Math.round((new Date(date).getTime() - Date.now()) / 3_600_000);
  if (hours < 2) return 'within an hour';
  return hours < 48 ? `in ${hours} hours` : `in ${Math.round(hours / 24)} days`;
}

export const formatNumber = (n) => new Intl.NumberFormat('en').format(n ?? 0);
/** plural(1, 'chunk') → "1 chunk", plural(3, 'chunk') → "3 chunks" */
export const plural = (n, word, many = `${word}s`) => `${formatNumber(n)} ${n === 1 ? word : many}`;
export const compactNumber = (n) =>
  (n ?? 0) < 10_000 ? formatNumber(n) : new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
export const percent = (ratio) => (ratio == null ? '—' : `${Math.round(ratio * 100)}%`);
/** 840 → "840 ms", 2350 → "2.4s"; empty/zero → "—" */
export const formatDuration = (ms) => (!ms ? '—' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)}s`);
/** How long people wait: "under a minute", "4 min", "3 h", "2 days" */
export function formatWait(ms) {
  const minutes = ms / 60_000;
  if (minutes < 1) return 'under a minute';
  if (minutes < 90) return `${Math.round(minutes)} min`;
  return minutes < 48 * 60 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} days`;
}
/** Time only for today ("6:00 PM"), otherwise date + time ("30 Nov, 12:04 AM"). */
export const formatTime = (d) =>
  new Date(d).toDateString() === new Date().toDateString()
    ? new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : formatDateTime(d);
export const formatDateTime = (d) =>
  new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function visitorLabel(c) {
  return c.visitorName || c.visitorEmail || `Visitor ${String(c.visitorId || '').slice(-5).toUpperCase()}`;
}

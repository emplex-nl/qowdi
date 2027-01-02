// A plain click on a link to another website opens next to the chat. Everything else, like a file, your own network or a click with Cmd, goes the way it always did.
const near = (h) => !h.includes('.') || h.includes(':') || /(^|\.)(localhost|local|lan|internal|home\.arpa)$/.test(h) || /^(0|10|127)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h);
export function linkOf(e, here) {
  const a = e.target.closest?.('a[href]'); if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.hasAttribute('download')) return '';
  const u = new URL(a.href); return /^https?:$/.test(u.protocol) && u.origin !== here && !near(u.hostname) ? u.href : '';
}

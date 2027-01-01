// Live updates. Every open screen of a user listens to one stream; the database holds the truth.
const listeners = new Map();
// quiet: an app in the background that only waits for notifications. It does not count as someone watching.
export function listen(userId, send, quiet = false) {
  send.quiet = quiet;
  if (!listeners.has(userId)) listeners.set(userId, new Set());
  listeners.get(userId).add(send);
  return () => listeners.get(userId)?.delete(send);
}
export function emit(userId, type, data = {}) { for (const send of listeners.get(userId) || []) send({ type, ...data }); }
export function emitAll(type, data = {}) { for (const userId of listeners.keys()) emit(userId, type, data); }
export const watching = (userId) => [...(listeners.get(userId) || [])].some((s) => !s.quiet);

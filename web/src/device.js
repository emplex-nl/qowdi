import { useSyncExternalStore } from 'react';

// In the Mac app this is the Mac you are on, with the folders you opened there. In a browser and on a phone there is none.
const app = window.webkit?.messageHandlers?.device; let device = null; const subs = new Set();
const set = (d) => { device = d; for (const f of subs) f(); };
if (app) { addEventListener('qowdi:device', (e) => set(e.detail)); app.postMessage({ do: 'hello' }).then(set, () => {}); }
export const useDevice = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => device);
const ask = async (m) => { try { return await app.postMessage(m); } catch (e) { throw new Error(String(e?.message || e)); } };
// Asks for a folder. Gives its path, or nothing when you changed your mind.
export const openFolder = () => ask({ do: 'open' });
export const closeFolder = (path) => ask({ do: 'close', path });
// Goes on with a session of this Mac. True when its folder is open; the app asks once for a folder that is new to it.
export const resume = async (path) => { try { return await ask({ do: 'resume', path }); } catch (e) { if (!/Not allowed/.test(e.message)) throw e; return !!await openFolder(); } }; // an app from before this could only open a folder by hand
// The same computer under another id, for example after a new installation: its name still matches what the server keeps.
export const isHere = (device, t) => device.id === t.deviceId || device.name.replace(/\.local$/i, '').replaceAll('-', ' ') === t.device;
// An app that runs on this Mac, shown by the Mac app at its own address. `look` says where on the page it goes.
export const look = (m) => ask({ do: 'look', ...m });
export const picture = () => ask({ do: 'picture' });
export const servePages = (path, root) => ask({ do: 'serve', path, root });

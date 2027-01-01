import { Agent } from 'node:https';
import * as webpush from 'web-push';
import { emit } from './bus.js';
import { all, get, parse, run } from './db.js';
import { config } from './config.js';
import { publicLookup } from './net.js';
const agent = new Agent({ lookup: publicLookup });
export function vapid() {
  let k = parse(get("SELECT value FROM kv WHERE key='vapid'")?.value, null);
  if (!k) { k = webpush.generateVAPIDKeys(); run("INSERT INTO kv(key,value) VALUES('vapid',?)", JSON.stringify(k)); }
  return k;
}
export async function notify(userId, { title, body, url = '/' }) {
  emit(userId, 'notify', { title, body, url });
  const k = vapid();
  await Promise.all(all('SELECT * FROM push_subs WHERE user_id=?', userId).map((s) => webpush.sendNotification(parse(s.sub), JSON.stringify({ title: title.slice(0, 80), body: body.slice(0, 180), url }), { TTL: 3600, timeout: 10_000, agent, vapidDetails: { subject: `https://${config.publicHosts[0] || 'localhost'}`, publicKey: k.publicKey, privateKey: k.privateKey } })
    .catch((e) => { if (e.statusCode === 404 || e.statusCode === 410) run('DELETE FROM push_subs WHERE endpoint=?', s.endpoint); else console.error('Notification failed:', e.statusCode || e.message); })));
}

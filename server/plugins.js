// Extras that someone switches on for themselves. What is off leaves no trace: no button, no page, no tool.
import { emit } from './bus.js';
import { PLUGINS } from './catalog.js';
import { get, parse, run } from './db.js';
import { fail } from './fail.js';

const key = (userId) => `plugins:${userId}`;
export const pluginsOf = (userId) => parse(get('SELECT value FROM kv WHERE key=?', key(userId))?.value || '[]').filter((id) => PLUGINS.some((p) => p.id === id));
export const hasPlugin = (userId, id) => pluginsOf(userId).includes(id);

export const pluginApi = {
  'GET /api/plugins': (c) => { const on = pluginsOf(c.user.id); c.send(200, PLUGINS.map((p) => ({ ...p, on: on.includes(p.id) }))); },
  async 'PATCH /api/plugins/:id'(c) {
    if (!PLUGINS.some((p) => p.id === c.params.id)) fail(404, 'That plugin does not exist.');
    const on = pluginsOf(c.user.id).filter((id) => id !== c.params.id); if ((await c.json()).on) on.push(c.params.id);
    run('INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key(c.user.id), JSON.stringify(on));
    emit(c.user.id, 'changed', { what: 'status' }); c.send(200, { ok: true });
  },
};

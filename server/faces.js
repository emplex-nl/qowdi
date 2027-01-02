// A face from a few words. The chat model the owner picked designs it, and only a drawing the avatar engine accepts comes back: an outline and two eyes, never SVG or HTML.
import { readFileSync } from 'node:fs';
import { validateAvatar } from 'open-bot-avatar';
import { fail } from './fail.js';
import { chat, withEngine } from './provider.js';
import { resolve } from './uses.js';

const TRIES = 3; let rules;
const found = (t) => { const a = t.indexOf('{'), b = t.lastIndexOf('}'); try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; } };
export const facesApi = {
  async 'POST /api/faces/draw'(c) {
    const b = await c.json(); const about = String(b.about ?? '').trim().slice(0, 300); if (!about) fail(400, 'Write what it should look like first.');
    rules ||= readFileSync(new URL('./faces/prompt.md', import.meta.url), 'utf8'); const messages = [{ role: 'system', content: rules }, { role: 'user', content: about }];
    for (let i = 0; i < TRIES; i++) {
      const r = await withEngine(resolve('chat'), () => chat({ messages, maxTokens: 4000, signal: c.signal, meta: { userId: c.user.id } })); const t = (r.text || '').slice(0, 20_000); const v = validateAvatar(found(t));
      if (v.ok) return c.send(200, { avatar: v.value });
      messages.push({ role: 'assistant', content: t || '(nothing)' }, { role: 'user', content: `The engine refused this:\n${v.errors.slice(0, 8).map((e) => `- ${typeof e === 'string' ? e : e.message || JSON.stringify(e)}`).join('\n')}\nAnswer with only the corrected JSON on one line.` });
    }
    fail(502, 'That drawing did not work out. Try again, or describe a simpler object.');
  },
};

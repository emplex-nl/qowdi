// Keeps an open page: saves it by itself, and puts what others write together with what you write.
import { merge } from '../../../server/merge.js';

const PARTS = ['title', 'icon', 'body']; const differs = (a, b) => PARTS.some((k) => a[k] !== b[k]);
// page: what the server had. mine(base): what is on the screen now. show(next, theirs, was): put this on the screen. told({state, clash}): how it stands.
export function makeKeeper({ page, heard = page.rev, dirty = false, load, send, restore, mine, show, told, soon = 800, later = 4000 }) {
  let base = page; let clash = null; let gone = false; let job = Promise.resolve(); let timer = 0; let shut = false; let last = '';
  const say = (state) => { const s = state + (clash?.rev || ''); if (s !== last) { last = s; told({ state, clash }); } }; const plan = (ms) => { clearTimeout(timer); if (!shut) timer = setTimeout(flush, ms); };
  // Their page on the screen, with what you wrote in the meantime. Only when both changed the same words a person has to choose.
  const take = (theirs) => {
    const was = base; const my = dirty ? mine(base) : base; const body = merge(base.body, my.body, theirs.body); heard = Math.max(heard, theirs.rev);
    if (body === null) { clash = theirs; say('clash'); return false; }
    const next = { title: my.title !== base.title ? my.title : theirs.title, icon: my.icon !== base.icon ? my.icon : theirs.icon, body }; base = theirs; dirty = differs(next, theirs); show(next, theirs, was); return true;
  };
  const run = async () => {
    clearTimeout(timer);
    try {
      for (let i = 0; i < 20; i++) {
        if (clash || gone) return false;
        if (heard > base.rev) { const theirs = await load(); if (theirs.deleted) { gone = true; say('gone'); return false; } heard = theirs.rev; if (theirs.rev !== base.rev && !take(theirs)) return false; }
        const next = dirty ? mine(base) : base; dirty = false; if (!differs(next, base)) { say('saved'); return true; }
        say('saving');
        try { const { rev } = await send({ rev: base.rev, title: next.title, icon: next.icon, body: next.body }); base = { ...base, title: next.title, icon: next.icon, body: next.body, rev }; heard = Math.max(heard, rev); } catch (e) { dirty = true; if (e.status !== 409) throw e; heard = Math.max(heard, base.rev + 1); }
      }
      plan(soon); return false;
    } catch (e) { if (e.status === 410 || e.status === 404) { gone = true; say('gone'); } else { if (dirty) say(e.status >= 400 && e.status < 500 ? 'failed' : 'away'); plan(later); } return false; }
  };
  const flush = () => { job = job.then(run); return job; };
  return {
    flush, touch() { dirty = true; if (!clash && !gone) { if (last !== 'away' && last !== 'failed') say('waiting'); plan(soon); } },
    hear(rev) { if (!rev || rev > heard) { heard = Math.max(heard, rev || base.rev + 1); flush(); } }, // without a number: look again
    take(theirs) { job = job.then(() => { clash = null; take(theirs); }); return job.then(run); }, // an undo, or an older version
    // Both texts stay in the history, whichever you choose.
    choose(which) { const theirs = clash; if (!theirs) return job; clash = null; base = theirs; dirty = true; job = job.then(run).then(async (ok) => { if (ok && which === 'theirs') { const back = await restore(theirs); dirty = false; take(back); } return ok; }); return job; },
    left: () => dirty || clash ? { base, ...mine(base) } : null, get base() { return base; }, shut() { shut = true; clearTimeout(timer); return flush(); },
  };
}

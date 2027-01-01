import { sentences, spoken } from './voice.js';

// The conversation in a call: who speaks when, and what counts as something you said. No screen and no sound in here, so it can be tested.
// line: { play(audio, mouth), volume?(0..1) }, voice(text, signal) -> { audio, language }, hear(blob, language) -> text, send(text) -> message id, stop()
const LETTERS = { Han: 'zh ja', Hiragana: 'ja', Katakana: 'ja', Hangul: 'ko', Arabic: 'ar fa ur', Hebrew: 'he yi', Cyrillic: 'ru uk bg sr be mk kk', Greek: 'el', Devanagari: 'hi mr ne', Thai: 'th', Bengali: 'bn', Tamil: 'ta' };
// A cough or a bit of noise often comes back as a few words in a script this person never uses.
export const strange = (text, languages) => Object.entries(LETTERS).some(([script, of]) => new RegExp(`\\p{Script=${script}}`, 'u').test(text) && !languages.some((l) => l && of.split(' ').includes(l.slice(0, 2).toLowerCase())));
const wordsOf = (t) => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
// The agent's own voice, picked up by the microphone
export const echo = (text, said) => { const w = wordsOf(text); const own = new Set(wordsOf(said)); return w.length > 2 && w.filter((x) => own.has(x)).length / w.length >= 0.75; };
const HUMS = new Set('m mm mmm mhm hm hmm uh um uhm eh ehm aha ah oh yy yyy ee eee'.split(' '));
const nothing = (text) => wordsOf(text).every((w) => HUMS.has(w));
// The first words of an answer may go ahead at a comma, so the voice starts sooner.
const early = (t) => /^([\s\S]{28,}?[,;])\s/.exec(t)?.[1];

export function makeTalk({ line, voice, hear, send, stop, show, caption, mouth = () => {}, trouble = () => {}, languages = [] }) {
  const s = { state: '', queue: [], now: null, round: new AbortController(), buffer: '', after: Infinity, early: [], finished: true, first: true, hearing: false, over: false, ended: 0, held: [], said: [], language: '', closed: false, chain: Promise.resolve() };
  const state = (v) => { if (s.state !== v) { s.state = v; show(v); } };
  const settle = () => state(s.hearing ? 'hearing' : s.now?.playing ? 'talking' : s.finished && !s.queue.length ? 'listening' : 'thinking');
  // The next two sentences are made ahead; more would be wasted when you interrupt.
  const order = () => { for (const q of s.queue.slice(0, 2)) if (!q.sound) { q.sound = voice(q.text, s.round.signal); q.sound.catch(() => {}); } };
  const pump = async () => {
    order(); if (s.now || s.hearing || s.held.length || s.closed || !s.queue.length) return settle();
    const q = s.queue[0]; const me = s.now = { q, stop() {} }; const { signal } = s.round;
    try {
      const { audio, language } = await q.sound; if (signal.aborted || s.closed) return;
      if (s.now !== me) return; if (language) s.language = language;
      const p = await line.play(audio, mouth); if (s.now !== me) return p.stop();
      me.stop = p.stop; me.playing = true; s.said = [...s.said, q.text].slice(-3); caption({ text: q.text }); state('talking'); await p.done;
    } catch (e) { if (!signal.aborted && !s.closed) trouble(e); }
    if (s.now !== me) return;
    s.now = null; s.ended = Date.now(); mouth(0); s.queue.shift(); pump();
  };
  // Silent, but the sentence stays at the front of the line.
  const pause = () => { const n = s.now; if (!n) return; s.now = null; n.stop(); mouth(0); };
  const hush = () => { s.round.abort(); s.round = new AbortController(); pause(); s.queue = []; s.buffer = ''; line.volume?.(1); };
  const say = (text) => { const t = spoken(text); if (!t || !/[\p{L}\p{N}]/u.test(t)) return; s.first = false; s.queue.push({ text: t }); pump(); };
  const goOn = () => { line.volume?.(1); pump(); };
  const understand = async (blob, length, over) => {
    let text = '';
    if (length >= 120) try {
      const known = [...languages, s.language]; text = await hear(blob, length < 1200 ? s.language : '');
      if (strange(text, known)) { text = s.language && length >= 1200 ? await hear(blob, s.language) : ''; if (strange(text, known)) text = ''; }
      if (nothing(text) || (over && echo(text, s.said.join(' ')))) text = '';
    } catch (e) { if (!s.closed) trouble(e); text = ''; }
    if (s.closed) return;
    if (text) { s.held.push(text); hush(); caption({ text: s.held.join(' '), soft: true }); }
    if (s.hearing) return; // you went on talking: it goes along with the rest
    if (!s.held.length) return goOn();
    const all = s.held.join(' '); s.held = []; const busy = !s.finished;
    s.finished = false; s.first = true; s.after = Infinity; s.early = []; settle();
    try { if (busy) await stop(); const id = await send(all); if (s.closed) return; s.after = id; for (const f of s.early.splice(0)) f(); } catch (e) { s.finished = true; trouble(e); settle(); }
  };
  const talk = {
    state: () => s.state, speaking: () => !!s.now, language: () => s.language,
    open(text, sound) { s.language = sound.language || ''; s.queue.push({ text, sound: Promise.resolve(sound) }); pump(); },
    // From the ear
    start() { s.hearing = true; s.over = !!s.now || Date.now() - s.ended < 600; line.volume?.(0.25); settle(); },
    sure() { pause(); order(); }, // this is no click or cough, so the agent stops to listen
    end(blob, length) { s.hearing = false; const { over } = s; s.chain = s.chain.then(() => understand(blob, length, over)); settle(); return s.chain; },
    // From the agent. The first words can be faster than the answer to what was sent.
    delta(id, text) {
      if (s.after === Infinity) { if (!s.finished) s.early.push(() => talk.delta(id, text)); return; } if (id <= s.after) return;
      s.buffer += text; const { ready, rest } = sentences(s.buffer); s.buffer = rest; ready.forEach(say);
      if (s.first) { const go = early(s.buffer); if (go) { s.buffer = s.buffer.slice(go.length); say(go); } }
    },
    message(id, running, error) {
      if (s.after === Infinity) { if (!s.finished) s.early.push(() => talk.message(id, running, error)); return; } if (id <= s.after || running) return;
      s.finished = true; if (error) trouble(new Error(error)); const rest = s.buffer; s.buffer = ''; say(rest); pump();
    },
    close() { s.closed = true; hush(); },
  };
  return talk;
}

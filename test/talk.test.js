import assert from 'node:assert/strict';
import { test } from 'node:test';
import { echo, makeTalk, strange } from '../web/src/talk.js';
import { makeEar, voiced } from '../web/src/voice.js';

const tick = (ms = 5) => new Promise((ok) => setTimeout(ok, ms));
// A call with a pretend line: every sentence plays until play.end() says it is over.
function call({ hears = [], languages = ['pl'] } = {}) {
  const log = { played: [], asked: [], sent: [], stops: 0, volume: 1, hints: [], aborted: 0, state: '', trouble: [] }; let ends = null; let id = 10;
  const talk = makeTalk({ languages, show: (v) => { log.state = v; }, caption() {}, trouble: (e) => log.trouble.push(e.message),
    line: { volume: (v) => { log.volume = v; }, play: async (audio) => { log.played.push(audio); let ok; const done = new Promise((r) => { ok = r; }); ends = ok; return { done, stop: ok }; } },
    voice: async (text, signal) => { log.asked.push(text); signal.addEventListener('abort', () => { log.aborted++; }); return { audio: text, language: 'pl' }; },
    hear: async (blob, language) => { log.hints.push(language); return hears.shift() ?? ''; }, send: async (t) => { log.sent.push(t); return ++id; }, stop: async () => { log.stops++; } });
  return { talk, log, over: async () => { ends(); await tick(); }, say: async (ms = 2000) => { talk.start(); await tick(); await talk.end('wav', ms); await tick(); } };
}
test('a call goes from hello to question to answer', async () => {
  const c = call({ hears: ['Jaka jest pogoda?'] }); c.talk.open('Hej!', { audio: 'Hej!', language: 'pl' }); await tick(); assert.equal(c.log.state, 'talking');
  await c.over(); assert.equal(c.log.state, 'listening'); await c.say(); assert.deepEqual(c.log.sent, ['Jaka jest pogoda?']); assert.equal(c.log.state, 'thinking'); assert.equal(c.log.stops, 0);
  c.talk.delta(12, 'Jutro rano będzie dość pochmurno, a potem '); await tick(); assert.deepEqual(c.log.played.slice(1), ['Jutro rano będzie dość pochmurno,'], 'the first words go ahead');
  c.talk.delta(12, 'wyjdzie słońce. Weź '); c.talk.delta(12, 'kurtkę.'); c.talk.message(12, false); await c.over(); await c.over(); await c.over();
  assert.deepEqual(c.log.played.slice(1), ['Jutro rano będzie dość pochmurno,', 'a potem wyjdzie słońce.', 'Weź kurtkę.']); assert.equal(c.log.state, 'listening');
});
test('noise and its own voice do not stop the agent', async () => {
  const c = call({ hears: ['', 'mhm', '是什么?', '', 'masz jutro dentystę o dziewiątej', 'Nie, przełóż to'] }); c.talk.open('Masz jutro dentystę o dziewiątej, pamiętaj.', { audio: 'a', language: 'pl' }); await tick();
  for (let i = 0; i < 4; i++) { c.talk.start(); assert.equal(c.log.volume, 0.25); await c.talk.end('wav', 1500); assert.equal(c.log.volume, 1); assert.deepEqual(c.log.played, ['a']); assert.equal(c.log.state, 'talking'); }
  await c.say(); assert.deepEqual(c.log.sent, ['Nie, przełóż to']); assert.equal(c.log.state, 'thinking');
});
test('a longer noise pauses the sentence and it starts again', async () => {
  const c = call({ hears: [''] }); c.talk.open('Hej, tu Pepper.', { audio: 'a', language: 'pl' }); await tick(); c.talk.start(); c.talk.sure(); await tick(); assert.equal(c.log.state, 'hearing'); await c.talk.end('wav', 900); await tick(); assert.deepEqual(c.log.played, ['a', 'a']);
});
test('an interruption stops the answer and the voice that is still being made', async () => {
  const c = call({ hears: ['Opowiedz coś', 'Stop, inaczej'] }); await c.say(); c.talk.delta(12, 'Jedno zdanie tutaj jest. Drugie zdanie tutaj jest. Trzecie zdanie tutaj jest. Czwarte zdanie. '); await tick();
  assert.equal(c.log.asked.length, 2, 'only two sentences ahead'); await c.say(); assert.equal(c.log.stops, 1); assert.ok(c.log.aborted >= 2); assert.deepEqual(c.log.sent, ['Opowiedz coś', 'Stop, inaczej']);
  c.talk.delta(12, 'Stary tekst dalej. '); await tick(); assert.equal(c.log.played.length, 1, 'the old answer stays silent'); c.talk.message(13, false); assert.equal(c.log.state, 'listening');
});
test('a pause in the middle of what you say keeps it together, and a short word gets the language of the call', async () => {
  const c = call({ hears: ['Przypomnij mi', 'żeby kupić mleko', 'Tak'] }); const t = c.talk; t.start(); const one = t.end('wav', 1500); t.start(); await one; assert.deepEqual(c.log.sent, []); await t.end('wav', 1500); assert.deepEqual(c.log.sent, ['Przypomnij mi żeby kupić mleko']);
  t.delta(12, 'Dobrze, zapisane. '); await tick(); t.message(12, false); await c.over(); await c.say(300); assert.equal(c.log.hints.at(-1), 'pl'); assert.equal(c.log.hints[0], '');
});
test('words of an answer that come before the message is confirmed are not lost', async () => {
  const c = call({ hears: ['Hej'] }); const t = c.talk; t.start(); const p = t.end('wav', 1500); await Promise.resolve(); await p; t.delta(12, 'No cześć, jak leci? '); await tick(); assert.deepEqual(c.log.played, ['No cześć, jak leci?']);
});
test('strange scripts and echoes', () => {
  assert.ok(strange('是什么?', ['pl', 'nl-NL'])); assert.ok(!strange('是什么?', ['zh-CN'])); assert.ok(!strange('Zażółć gęślą jaźń', ['pl'])); assert.ok(echo('dentist tomorrow at nine', 'You have the dentist tomorrow at nine.')); assert.ok(!echo('tomorrow', 'Today or tomorrow?'));
});
test('the ear hears a voice and not a hiss, a click or a hum that stays', () => {
  const rate = 48000; const tone = (ms, loud = 0.2) => Array.from({ length: Math.round(ms / 1000 * rate / 2048) }, (_, k) => Float32Array.from({ length: 2048 }, (_, i) => { const t = (k * 2048 + i) / rate; return loud * (Math.sin(2 * Math.PI * 140 * t) + 0.6 * Math.sin(2 * Math.PI * 280 * t) + 0.4 * Math.sin(2 * Math.PI * 420 * t)) / 2; }));
  const hiss = (ms, loud = 0.2) => Array.from({ length: Math.round(ms / 1000 * rate / 2048) }, () => Float32Array.from({ length: 2048 }, () => (Math.random() - 0.5) * 2 * loud));
  assert.ok(voiced(tone(50)[0], rate)); assert.ok(!voiced(hiss(50)[0], rate));
  const run = (...parts) => { const out = []; const ear = makeEar({ rate, speaking: () => false, onStart: () => out.push('start'), onSure: () => out.push('sure'), onEnd: (b, ms) => out.push(Math.round(ms / 100)) }); for (const c of parts.flat()) ear(c); return out; };
  const rest = (ms) => hiss(ms, 0.001);
  assert.deepEqual(run(rest(1000), hiss(1500), rest(1000)), []); assert.deepEqual(run(rest(1000), tone(60), rest(1000)), []);
  assert.deepEqual(run(rest(1000), tone(1000), rest(1000)).slice(0, 2), ['start', 'sure']); assert.equal(run(rest(1000), tone(300), rest(1000)).length, 2);
  assert.equal(run(rest(500), tone(8000, 0.05)).length, 3, 'a hum ends by itself');
});

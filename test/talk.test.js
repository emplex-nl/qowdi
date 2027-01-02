import assert from 'node:assert/strict';
import { test } from 'node:test';
import { echo, makeLive, makeTalk, strange } from '../web/src/talk.js';
import { fromPcm, makeEar, makeTape, pcm, resample, voiced } from '../web/src/voice.js';

const tick = (ms = 5) => new Promise((ok) => setTimeout(ok, ms));
// A call with a pretend line: every sentence plays until play.end() says it is over.
function call({ hears = [], languages = ['pl'] } = {}) {
  const log = { left: 0, played: [], asked: [], sent: [], stops: 0, volume: 1, hints: [], aborted: 0, state: '', trouble: [] }; let ends = null; let id = 10;
  const talk = makeTalk({ languages, leave: () => { log.left++; }, show: (v) => { log.state = v; }, caption() {}, trouble: (e) => log.trouble.push(e.message),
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
test('the call ends when the goodbye is heard, and not when you say something more', async () => {
  const c = call({ hears: ['No to pa', 'Czekaj, jeszcze jedno', 'Dobra, pa', ''] }); await c.say(); c.talk.delta(12, 'Na razie, trzymaj się! '); await tick(); c.talk.message(12, true, '', { bye: true }); c.talk.message(12, false, '', { bye: true }); await tick(); assert.equal(c.log.left, 0, 'it still says goodbye');
  c.talk.start(); await c.over(); assert.equal(c.log.left, 0, 'you are talking'); await c.talk.end('wav', 1500); await tick(); assert.equal(c.log.left, 0); assert.deepEqual(c.log.sent, ['No to pa', 'Czekaj, jeszcze jedno']);
  c.talk.message(12, false, '', { bye: true }); c.talk.delta(13, 'Jasne, zapisane. '); await tick(); c.talk.message(13, false); await c.over(); assert.equal(c.log.left, 0, 'the old goodbye is over'); assert.equal(c.log.state, 'listening');
  await c.say(); c.talk.delta(14, 'Do usłyszenia! '); await tick(); c.talk.message(14, false, '', { bye: true }); c.talk.start(); const p = c.talk.end('wav', 900); assert.equal(c.log.left, 0); await p; await c.over(); await tick(); assert.equal(c.log.left, 1, 'a noise does not keep it open');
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

// Live calls: the tape and the microphone, with a clock the test moves.
const sound = (seconds, v = 0.3) => Buffer.from(pcm(new Float32Array(24000 * seconds).fill(v)).buffer).toString('base64');
function liveCall() {
  const log = { at: 0, put: [], hushed: 0, sent: [], heard: [], states: [], words: [], volume: 1, started: 0 };
  const talk = makeLive({ line: { rate: 16000, volume: (v) => { log.volume = v; }, stream: (o) => makeTape({ ...o, clock: () => log.at, put: (x, from) => log.put.push({ seconds: x.length / 24000, from }), hush: () => { log.hushed++; } }) },
    send: async (b) => { log.sent.push(new Int16Array(b)); }, heard: (item, ms) => log.heard.push([item, ms]), show: (v) => log.states.push(v), caption: (c) => log.words.push(c.text), started: () => { log.started++; } });
  return { talk, log };
}
test('live sound is made ready for the line, and back', () => {
  for (const rate of [16000, 44100, 48000]) { const fit = resample(rate, 24000); let n = 0; let top = 0; for (let i = 0; i < 50; i++) { const out = fit(Float32Array.from({ length: 1024 }, (_, k) => Math.sin((i * 1024 + k) / rate * 2 * Math.PI * 300) * 0.5)); n += out.length; for (const v of out) top = Math.max(top, Math.abs(v)); } assert.ok(Math.abs(n - 50 * 1024 / rate * 24000) < 4, `${rate}: ${n}`); assert.ok(top > 0.45 && top <= 0.5); }
  const back = fromPcm(sound(0.01)); assert.equal(back.length, 240); assert.ok(Math.abs(back[9] - 0.3) < 0.001);
});
test('a live voice plays without gaps, and the words follow it', async () => {
  const { talk, log } = liveCall(); talk.event({ t: 'busy', on: true }); assert.deepEqual(log.states, [], 'it still rings'); talk.event({ t: 'said', item: 'a', text: 'Hi there. How are you?' }); talk.event({ t: 'sound', item: 'a', data: sound(1) }); talk.event({ t: 'sound', item: 'a', data: sound(1) });
  assert.equal(log.started, 1); assert.equal(talk.state(), 'talking'); assert.equal(log.put[1].from, log.put[0].from + 1); log.at = 0.5; await tick(50); assert.equal(log.words.at(-1), 'Hi there.'); log.at = 1.8; await tick(50); assert.equal(log.words.at(-1), 'How are you?');
  talk.event({ t: 'busy', on: false }); log.at = 2.2; await tick(50); assert.equal(talk.state(), 'listening'); talk.close();
});
test('talking through a live voice stops it and tells how much you heard', async () => {
  const { talk, log } = liveCall(); talk.event({ t: 'sound', item: 'a', data: sound(3) }); log.at = 1.1; talk.event({ t: 'hear', on: true }); talk.event({ t: 'hush' });
  assert.equal(log.hushed, 1); assert.deepEqual(log.heard, [['a', 1000]]); assert.equal(talk.state(), 'hearing'); talk.close();
});
test('a live call ends when the goodbye was spoken', async () => {
  let left = 0; let playing = true; let idle; const t = makeLive({ line: { rate: 24000, stream: (o) => { idle = o.idle; return { add() {}, playing: () => playing, cut: () => [] }; } }, send: async () => {}, heard() {}, show() {}, caption() {}, leave: () => { left++; } });
  t.event({ t: 'sound', item: 'a', data: '' }); t.message(5, false, '', { bye: true, again: true }); t.event({ t: 'busy', on: false }); playing = false; idle(); assert.equal(left, 0, 'an old call'); playing = true;
  t.message(6, true, '', { bye: true }); assert.equal(left, 0); t.event({ t: 'hear', on: true }); t.event({ t: 'hear', on: false }); t.message(6, false, '', { bye: true }); playing = false; idle(); assert.equal(left, 0, 'you said something more'); playing = true; t.message(7, false, '', { bye: true }); playing = false; idle(); assert.equal(left, 1);
});
test('while it speaks, a live line gets silence and not its own echo; when you speak it gets your first words too', async () => {
  const { talk, log } = liveCall(); const loudest = () => Math.max(0, ...log.sent.flatMap((b) => [...b].map(Math.abs))); const quiet = () => new Float32Array(1024).fill(0.002); const voice = (i) => Float32Array.from({ length: 1024 }, (_, k) => Math.sign(Math.sin((i * 1024 + k) / 16000 * 2 * Math.PI * 140)) * 0.3);
  talk.mic(voice(0)); await tick(); assert.equal(log.sent.length, 0, 'nothing before it picks up'); talk.event({ t: 'sound', item: 'a', data: sound(60) }); for (let i = 0; i < 20; i++) talk.mic(quiet()); await tick(); assert.ok(log.sent.length); assert.equal(loudest(), 0);
  for (let i = 0; i < 20; i++) talk.mic(voice(i)); await tick(); assert.ok(loudest() > 9000); assert.equal(log.volume, 0.25); assert.equal(talk.state(), 'hearing'); talk.close(); assert.equal(log.volume, 1);
});

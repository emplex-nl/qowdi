// The microphone, and turning speech into WAV that every speech model understands.
export async function openMic(onChunk) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('The microphone needs a secure address. Open Qowdi on this computer, or over https.');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) { throw new Error(e.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it for Qowdi in your browser settings.' : 'No microphone was found.'); }
  const ctx = new AudioContext(); await ctx.resume(); ctx.onstatechange = () => { if (!['running', 'closed'].includes(ctx.state)) ctx.resume().catch(() => {}); }; await ctx.audioWorklet.addModule('/mic.js');
  const from = ctx.createMediaStreamSource(stream); const node = new AudioWorkletNode(ctx, 'mic'); node.port.onmessage = (e) => onChunk(e.data);
  const mute = ctx.createGain(); mute.gain.value = 0; from.connect(node).connect(mute).connect(ctx.destination);
  return { ctx, rate: ctx.sampleRate, mute(on) { for (const t of stream.getTracks()) t.enabled = !on; }, close() { node.port.onmessage = null; for (const t of stream.getTracks()) t.stop(); ctx.close(); } };
}
// A phone line: your microphone in, the agent's voice out. In a browser the speaker button silences the voice; the iPhone app
// has a real one, that moves it between your ear and the room (see apple/Sources/Call.swift).
export const openLine = (onChunk, onLost) => window.qowdiApp === 'ios' && window.webkit?.messageHandlers?.call ? phoneLine(onChunk, onLost) : webLine(onChunk);
async function webLine(onChunk) {
  const mic = await openMic(onChunk); const { ctx } = mic; const out = ctx.createGain(); out.connect(ctx.destination); const soft = ctx.createGain(); soft.connect(out);
  return { ...mic, speaker(on) { out.gain.value = on ? 1 : 0; }, volume(v) { soft.gain.setTargetAtTime(v, ctx.currentTime, 0.04); }, async play(audio, level) {
    const src = ctx.createBufferSource(); src.buffer = await ctx.decodeAudioData(audio.slice(0)); const meter = ctx.createAnalyser(); meter.fftSize = 512; src.connect(meter).connect(soft); const bins = new Float32Array(512); let open = 0; let on = true;
    const move = () => { if (!on) return; meter.getFloatTimeDomainData(bins); open = ease(open, loudness(bins)); level?.(open.toFixed(3)); requestAnimationFrame(move); };
    const done = new Promise((ok) => { src.onended = () => { on = false; ok(); }; }); src.start(); move(); return { done, ms: src.buffer.duration * 1000, stop() { on = false; try { src.stop(); } catch { /* already over */ } } };
  }, stream(o) {
    const on = new Set(); return makeTape({ ...o, clock: () => ctx.currentTime, put(sound, at) { const b = ctx.createBuffer(1, sound.length, LIVE_RATE); b.copyToChannel(sound, 0); const src = ctx.createBufferSource(); src.buffer = b; src.connect(soft); on.add(src); src.onended = () => on.delete(src); src.start(at); }, hush() { for (const src of on) try { src.stop(); } catch { /* already over */ } on.clear(); } });
  } };
}
const ease = (open, loud) => { const now = Math.min(1, loud * 6); return open + (now - open) * (now > open ? 0.6 : 0.25); };
const ask = (o) => window.webkit.messageHandlers.call.postMessage(o);
async function phoneLine(onChunk, onLost) {
  const hear = ({ detail }) => { if (detail === 'lost') return onLost(); const b = Uint8Array.fromBase64 ? Uint8Array.fromBase64(detail) : Uint8Array.from(atob(detail), (c) => c.charCodeAt(0)); onChunk(Float32Array.from(new Int16Array(b.buffer), (v) => v / 32768)); };
  addEventListener('qowdi:call', hear); try { await ask({ do: 'start' }); } catch (e) { removeEventListener('qowdi:call', hear); throw new Error(e.message || String(e)); }
  return { rate: 16000, mute: (on) => ask({ do: 'mute', on }), speaker: (on) => ask({ do: 'speaker', on }), close() { removeEventListener('qowdi:call', hear); ask({ do: 'end' }); }, async play(audio, level) {
    const bytes = new Uint8Array(audio); let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); const v = new DataView(audio); const wave = bytes[0] === 82 && bytes[8] === 87; const rate = wave ? v.getUint32(24, true) : 0; const began = performance.now(); let on = true; let open = 0;
    const move = () => { if (!on) return; const at = 44 + Math.floor((performance.now() - began) / 1000 * rate) * 2; let e = 0; for (let i = 0; i < 512 && at + i * 2 + 1 < bytes.length; i++) e += (v.getInt16(at + i * 2, true) / 32768) ** 2; open = ease(open, Math.sqrt(e / 512)); level?.(open.toFixed(3)); requestAnimationFrame(move); }; if (wave) move();
    return { done: ask({ do: 'play', data: btoa(s) }).finally(() => { on = false; }), ...(rate && { ms: (bytes.length - 44) / 2 / rate * 1000 }), stop() { if (on) { on = false; ask({ do: 'hush' }); } } };
  }, stream: (o) => makeTape({ ...o, clock: () => performance.now() / 1000, put: (sound) => { const b = new Uint8Array(loud48(sound)); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); ask({ do: 'play', data: btoa(s) }).catch(() => {}); }, hush: () => ask({ do: 'hush' }) }) };
}
// A live model sends its voice in small pieces, faster than it is spoken. The tape plays them after each other and knows what you heard so far.
export const LIVE_RATE = 24000; const PIECE = LIVE_RATE / 5;
export function makeTape({ clock, put, hush, level = () => {}, moved = () => {}, idle = () => {} }) {
  let parts = []; let end = 0; let open = 0; let beat; let loose = []; let wait;
  const heard = (item, t = clock()) => parts.reduce((n, p) => n + (p.item === item ? Math.max(0, Math.min(t, p.to) - p.from) * 1000 : 0), 0);
  const tick = () => {
    const t = clock(); const p = parts.find((x) => t < x.to);
    if (!p) { if (loose.length) return; clearInterval(beat); beat = 0; open = 0; level(0); idle(); return; }
    if (t < p.from) return; const i = Math.floor((t - p.from) * LIVE_RATE); open = ease(open, loudness(p.sound.subarray(i, i + 512).length ? p.sound.subarray(i, i + 512) : [0])); level(open.toFixed(3)); moved(p.item, heard(p.item, t));
  };
  const flush = () => { clearTimeout(wait); wait = 0; if (!loose.length) return; const { item } = loose[0]; const sound = join(loose.map((l) => l.sound)); loose = []; const from = Math.max(clock() + 0.1, end); end = from + sound.length / LIVE_RATE; parts = parts.filter((p) => p.item === item || p.to > clock()); parts.push({ item, sound, from, to: end }); put(sound, from); beat ||= setInterval(tick, 33); };
  return {
    add(item, sound) { if (loose.length && loose[0].item !== item) flush(); loose.push({ item, sound }); if (loose.reduce((n, l) => n + l.sound.length, 0) >= PIECE) flush(); else wait ||= setTimeout(flush, 80); beat ||= setInterval(tick, 33); },
    playing: (more = 0) => loose.length > 0 || clock() < end + more,
    // Silent at once. Gives how much of each piece of talk you heard.
    cut() { clearTimeout(wait); wait = 0; const t = clock(); const was = [...new Set([...parts.filter((p) => p.to > t), ...loose].map((p) => p.item))].map((item) => ({ item, ms: Math.round(heard(item, t)) })); if (was.length) hush(); parts = []; loose = []; end = 0; clearInterval(beat); beat = 0; open = 0; level(0); return was; },
  };
}
const join = (chunks) => { const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0)); let at = 0; for (const c of chunks) { all.set(c, at); at += c.length; } return all; };
// Another sample rate, piece by piece and without a click in between
export function resample(from, to) {
  const step = from / to; let rest = new Float32Array(0); let at = 0;
  return (chunk) => { const x = join([rest, chunk]); const out = []; for (; at + Math.max(1, step) < x.length; at += step) { const i = Math.floor(at); if (step > 1) { const j = Math.max(i + 1, Math.floor(at + step)); let s = 0; for (let k = i; k < j; k++) s += x[k]; out.push(s / (j - i)); } else out.push(x[i] + (x[i + 1] - x[i]) * (at - i)); } const drop = Math.floor(at); rest = x.slice(drop); at -= drop; return Float32Array.from(out); };
}
export const pcm = (sound) => Int16Array.from(sound, (v) => Math.max(-1, Math.min(1, v)) * 32767);
export const fromPcm = (text) => { const b = Uint8Array.from(atob(text), (c) => c.charCodeAt(0)); return Float32Array.from(new Int16Array(b.buffer, 0, b.length >> 1), (v) => v / 32768); };
// The phone plays files at 48 kHz, so that is what it gets.
function loud48(sound) { const n = sound.length * 2; const v = head(n, 48000); for (let i = 0; i < n; i++) { const k = i >> 1; v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, i % 2 ? (sound[k] + (sound[k + 1] ?? sound[k])) / 2 : sound[k])) * 32767, true); } return v.buffer; }
function head(n, rate) { const v = new DataView(new ArrayBuffer(44 + n * 2)); const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }; str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true); return v; }
// The tone you hear while it rings at the other side: one second on, three off
export function ringing(line) {
  const rate = 16000; const tone = Float32Array.from({ length: rate }, (_, i) => Math.sin(i / rate * 2 * Math.PI * 425) * .07 * Math.min(1, i / 320, (rate - i) / 320)); let on = true; let now; let wait;
  (async () => { const sound = await wav([tone], rate).arrayBuffer(); while (on) { try { now = await line.play(sound); if (!on) return now.stop(); await now.done; } catch { return; } await new Promise((ok) => { wait = setTimeout(ok, 3000); }); } })();
  return () => { on = false; clearTimeout(wait); now?.stop(); };
}
export const loudness = (chunk) => { let s = 0; for (const v of chunk) s += v * v; return Math.sqrt(s / chunk.length); };
export function wav(chunks, rate) {
  const all = join(chunks); const step = rate / 16000; const n = Math.floor(all.length / step); const v = head(n, 16000);
  for (let i = 0; i < n; i++) { const a = Math.floor(i * step); const b = Math.max(a + 1, Math.floor((i + 1) * step)); let s = 0; for (let j = a; j < b; j++) s += all[j] || 0; v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s / (b - a))) * 32767, true); }
  return new Blob([v], { type: 'audio/wav' });
}
// A voice has a pitch: the same wave comes back 80 to 400 times a second. A door, a keyboard or a fan does not do that.
export function voiced(chunk, rate) {
  const step = rate / 8000; const n = Math.floor(chunk.length / step); const x = new Float32Array(n); let mean = 0;
  for (let i = 0; i < n; i++) { const a = Math.floor(i * step); const b = Math.max(a + 1, Math.floor((i + 1) * step)); let v = 0; for (let j = a; j < b; j++) v += chunk[j]; x[i] = v / (b - a); mean += x[i] / n; }
  for (let i = 0; i < n; i++) x[i] -= mean;
  for (let lag = 20; lag <= 100 && lag < n / 2; lag++) { let ab = 0; let aa = 1e-9; let bb = 1e-9; for (let i = 0; i + lag < n; i++) { ab += x[i] * x[i + lag]; aa += x[i] * x[i]; bb += x[i + lag] * x[i + lag]; } if (ab > 0.55 * Math.sqrt(aa * bb)) return true; }
  return false;
}
// Hears when someone starts and stops talking. The quietest moment of the last seconds is the noise of the room.
// At a short pause the sound so far goes ahead (onPause), so the words are often there when it is sure that you are done. `patience` says how long that takes.
export function makeEar({ rate, onStart, onSure = () => {}, onPause = () => {}, onResume = () => {}, onEnd, speaking, patience = () => 700 }) {
  let on = false; let sure = false; let heard = 0; let quiet = 0; let kept = []; let low = []; let long = 0; let rest = false; let own = []; let bounce = 0.03;
  const done = () => { on = false; rest = false; const c = kept; const h = heard; kept = []; heard = 0; onEnd(wav(c, rate), h, quiet); };
  const ear = (chunk) => {
    const ms = chunk.length / rate * 1000; const l = loudness(chunk); low.push(l); if (low.length > 2500 / ms) low.shift();
    // What the microphone gets of the agent's own voice sets the bar: you are louder than that.
    const talks = speaking(); if (talks && !on) { own.push(l); if (own.length > 4000 / ms) own.shift(); if (own.length > 1000 / ms) bounce = Math.min(0.12, Math.max(0.03, own.toSorted((a, b) => a - b)[Math.floor(own.length * 0.8)] * 1.6)); }
    const floor = Math.min(...low); const bar = Math.max(talks && !on ? bounce : 0.01, floor * 3); const voice = l > bar && voiced(chunk, rate); kept.push(chunk);
    if (!on) {
      heard = voice ? heard + ms : Math.max(0, heard - ms); if (kept.length > 600 / ms) kept.shift();
      if (heard > (talks ? 200 : 120)) { on = true; sure = false; quiet = 0; long = 0; onStart(); }
    } else {
      long += ms; if (voice) { heard += ms; quiet = 0; if (rest) { rest = false; onResume(); } } else quiet += ms; if (!sure && heard > 400) { sure = true; onSure(); }
      if (!rest && quiet > 280 && long < 15_000) { rest = true; onPause(wav(kept, rate), heard); }
      if (quiet > patience() || long > 45_000) done();
    }
  };
  ear.end = () => { if (on) done(); }; // the microphone goes off in the middle of a sentence
  return ear;
}
// Cut streamed text into sentences that sound right on their own.
export function sentences(text) { const ready = []; let rest = text; let p; while ((p = piece(rest))) { ready.push(p.trim()); rest = rest.slice(p.length); } return { ready: ready.filter(Boolean), rest }; }
// The first words of an answer may be short, and may go ahead at a comma, so the voice starts sooner.
export const piece = (text, first) => (first ? /^([\s\S]{4,}?[.!?…](?=\s)|[\s\S]{16,}?[,;:](?=\s)|[^\n]*\n)/ : /^([\s\S]{12,}?[.!?…:](?=\s)|[^\n]*\n)/).exec(text)?.[0] || '';
export const spoken = (t) => t.replace(/```[\s\S]*?```/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, 'the link').replace(/[*_`#>|]/g, '').replace(/\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim();

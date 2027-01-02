// Each agent has its own browser. It reads in a light one. Chromium, with a profile that is kept, takes over when the user watches,
// when there is something to sign in to or to pay, and when a page needs more than the light one can do.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dir, HOME } from './config.js'; // first: it tells Playwright where the browser lives
import { chromium } from 'playwright-core';
import { browserProxy, checkUrl } from './net.js';
import { emit } from './bus.js';
import { get } from './db.js';
import { lightReady, openLight, stopLight } from './light.js';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const browserInstalled = () => { const rev = /chromium-(\d+)/.exec(chromium.executablePath())?.[1]; return existsSync(join(process.env.PLAYWRIGHT_BROWSERS_PATH, `chromium_headless_shell-${rev}`)); };
export const VIEW = { width: 1200, height: 800 };
const open = new Map(); // agentId -> Promise<{ctx,page,used,light}>

// What every page goes through and every address is checked with. The tests put their own pages behind it.
export const door = { proxy: browserProxy, check: checkUrl };
// Chromium takes memory that models want too. One more first closes the one that was left alone the longest, but never one that is being used.
const MOST = 3; const full = [];
async function makeRoom() {
  for (let n = full.length - MOST + 1; n > 0; n--) { const o = full.filter((x) => x.idle()).sort((a, b) => a.used() - b.used())[0]; if (!o) return; await o.close(); }
}
export async function chrome(key, { used, idle }) {
  if (!browserInstalled()) throw new Error('The browser is not installed yet. Install it in Settings, Plugins.');
  await makeRoom();
  const ctx = await chromium.launchPersistentContext(dir('profiles', key), {
    headless: true, chromiumSandbox: process.env.QOWDI_BROWSER_SANDBOX !== '0', viewport: VIEW, acceptDownloads: false, serviceWorkers: 'block',
    proxy: { server: await door.proxy() },
    args: ['--disable-features=WebRtcHideLocalIpsWithMdns', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
  });
  const one = { used, idle, close: () => ctx.close().catch(() => {}) }; full.push(one); ctx.on('close', () => full.splice(full.indexOf(one), 1));
  return ctx;
}
// An agent that waits for your OK needs its page as it is.
const waits = (agentId) => !!get("SELECT 1 FROM approvals WHERE agent_id=? AND status='waiting' LIMIT 1", agentId);
async function launch(agentId, userId) {
  let state; const ctx = await chrome(agentId, { used: () => state?.used || Date.now(), idle: () => !!state && state.used < Date.now() - 5 * 60_000 && !waits(agentId) });
  state = { ctx, page: ctx.pages()[0] || await ctx.newPage(), used: Date.now(), userId };
  const track = (page) => { state.page = page; page.on('dialog', (d) => d.dismiss().catch(() => {})); page.on('framenavigated', (f) => { if (f === page.mainFrame()) emit(userId, 'browser', { agentId, url: page.url() }); }); page.on('close', () => { state.page = ctx.pages().at(-1); }); };
  track(state.page); ctx.on('page', track);
  ctx.on('close', () => open.delete(agentId));
  return state;
}
async function small(agentId) {
  const { ctx, page, close } = await openLight(); const state = { ctx, page, light: true, used: Date.now(), close };
  ctx.on('page', (p) => { state.page = p; p.on('close', () => { state.page = ctx.pages().at(-1); }); });
  ctx.on('close', async () => { if (await open.get(agentId)?.catch(() => null) === state) open.delete(agentId); });
  return state;
}
// The same page again in Chromium, with the cookies that were set on the way.
async function grow(agent, s, url) {
  const at = url || s.page?.url() || ''; const cookies = await within(s.ctx.cookies()).catch(() => []); const big = await launch(agent.id, agent.user_id);
  for (const c of cookies) await big.ctx.addCookies([c]).catch(() => {});
  s.close(); if (/^https?:/.test(at)) await big.page.goto(at, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {});
  return big;
}
const keep = (agent, p) => { open.set(agent.id, p); p.catch(() => { if (open.get(agent.id) === p) open.delete(agent.id); }); return p; };
export async function session(agent, full = false, url = '') {
  let p = open.get(agent.id); const s0 = await p?.catch(() => null);
  if (full && s0?.light && open.get(agent.id) === p) keep(agent, grow(agent, s0, url));
  if (!open.has(agent.id)) keep(agent, full || !lightReady() ? launch(agent.id, agent.user_id) : small(agent.id).catch(() => launch(agent.id, agent.user_id)));
  const s = await open.get(agent.id); s.used = Date.now();
  if (!s.page || s.page.isClosed()) s.page = await s.ctx.newPage();
  if (full && /^https?:/.test(url) && s.page.url() === 'about:blank') await s.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {}); // the light one was already gone
  return s;
}
// Sites where the agent signed in or the user took over live in the kept profile, so they always open in Chromium.
const near = (h) => String(h).replace(/^\./, '').split('.').slice(-2).join('.');
export const urlHost = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
const listOf = (agent) => join(dir('profiles', agent.id), 'sites.json');
const hard = new Set(); // sites the light browser could not show, until the next start
function sites(agent) {
  try { return JSON.parse(readFileSync(listOf(agent), 'utf8')); } catch { /* a profile from before there was a list, or a new one */ }
  let found = []; const jar = ['Default/Cookies', 'Default/Network/Cookies'].map((f) => join(HOME, 'profiles', agent.id, f)).find((f) => existsSync(f));
  if (jar) try { const db = new DatabaseSync(jar, { readOnly: true }); found = [...new Set(db.prepare('SELECT DISTINCT host_key h FROM cookies WHERE is_httponly=1').all().map((r) => near(r.h)))]; db.close(); } catch { return []; }
  writeFileSync(listOf(agent), JSON.stringify(found), { mode: 0o600 }); return found;
}
export function remember(agent, h) { const all = sites(agent); if (h && !all.includes(near(h))) writeFileSync(listOf(agent), JSON.stringify([...all, near(h)].slice(-500)), { mode: 0o600 }); }
const big = (agent, h) => hard.has(near(h)) || sites(agent).includes(near(h));
export const isOpen = (agentId) => open.has(agentId);
export async function closeBrowser(agentId) { const s = await open.get(agentId)?.catch(() => null); await (s?.light ? s.close() : s?.ctx.close().catch(() => {})); open.delete(agentId); }
export const closeAll = async () => { await Promise.all([...open.keys()].map(closeBrowser)); await stopLight(); };
setInterval(async () => { for (const [k, p] of open) { const s = await p.catch(() => null); if (s && s.used < Date.now() - 10 * 60_000) closeBrowser(k); } }, 60_000).unref();

// Runs inside the page: numbers what can be clicked and returns readable text.
function look(n) {
  document.querySelectorAll('[data-hb],[data-hb-secret]').forEach((e) => { e.removeAttribute('data-hb'); e.removeAttribute('data-hb-secret'); });
  const seen = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const items = []; const from = n;
  const nodes = [...document.querySelectorAll('a[href],button,input:not([type=hidden]),textarea,select,[role=button],[role=link],[role=tab],[role=checkbox],[role=menuitem],[role=option],[role=combobox],[contenteditable=true]')].filter(seen);
  const inView = (e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
  for (const e of [...nodes.filter(inView), ...nodes.filter((e) => !inView(e))].slice(0, 90)) {
    e.setAttribute('data-hb', String(++n));
    const label = (e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.innerText || e.placeholder || e.title || e.name || e.querySelector?.('img')?.alt || '').replace(/\s+/g, ' ').trim().slice(0, 90);
    const kind = e.tagName === 'A' ? 'link' : e.tagName === 'SELECT' ? `choice (${[...e.options].slice(0, 12).map((o) => o.text.trim()).join(' / ')})` : e.tagName === 'INPUT' ? `input ${e.type}` : e.tagName.toLowerCase() === 'textarea' ? 'text box' : e.getAttribute('role') || e.tagName.toLowerCase();
    const value = e.hasAttribute('data-hb-kept') && e.value ? ' = (filled in from the vault)' : 'value' in e && e.value && e.type !== 'password' && e.tagName !== 'BUTTON' ? ` = "${String(e.value).slice(0, 60)}"` : '';
    items.push(`[${n}] ${kind} "${label}"${value}${e.disabled ? ' (disabled)' : ''}`);
  }
  // A key, setup key or recovery code that the page shows gets a number instead of its text, so it can be kept without the agent reading it.
  const gone = []; const near = (e) => { let b = e; for (let i = 0; i < 6 && b.parentElement && (b.parentElement.textContent || '').length < 1500; i++) b = b.parentElement; return `${b.innerText || ''} ${e.labels?.[0]?.innerText || ''} ${e.getAttribute('aria-label') || ''} ${e.name || ''} ${e.id || ''}`; };
  const KEYS = /(api|access|secret|private|signing|deploy|personal|licen[cs]e)[ _-]?(key|token)|client[ _-]?secret|\btokens?\b|\bsecrets?\b|shown? (only )?once|(see|show|view) (it|this|them)( \w+)? again|(copy|save|store) (it|this|your \w+|the \w+( \w+)?) now|sleutel|geheim|klucz|schlüssel|\bclé\b|\bclave\b|secreto/i;
  const TWO = /authenticat|two.?(step|factor)|\b2.?fa\b|\b2sv\b|setup key|one.time (code|pass)|twee.?(staps|factor)|zwei.?(faktor|schritt|stufen)|dwu.?(etapow|sk[lł]adnik)|deux (étapes|facteurs)|dos (pasos|factores)/i;
  const SPARE = /(recovery|back.?up|rescue|scratch|herstel|reserve|zapasow|wiederherstellung|secours|respaldo|recuperaci)[^\n]{0,24}(code|cód|kod)|kody? zapasow/i;
  const KNOWN = /^((sk|rk|pk)[-_]\w|gh[pousr]_|github_pat_|glpat-|xox[a-z]-|AKIA|AIza|hf_|npm_|shp(at|ss)_|whsec_|SG\.|eyJ[\w-]+\.[\w-]+\.)[\w.+/=-]{12,}$/;
  const random = (t) => t.length >= 16 && t.length <= 4000 && /^[!-~]+$/.test(t) && /\d/.test(t) && /[a-z]/i.test(t) && !/^[a-z]+:\/\/|@|^www\./i.test(t) && new Set(t).size >= 8;
  const seed = (t) => /^(?:[A-Z2-7]{4}[ -]?){4,16}[A-Z2-7]{0,3}=*$/i.test(t) && (/\d/.test(t) || t === t.toUpperCase() || /^(\w{4}[ -]){3}/.test(t));
  const word = (t) => t.replace(/^["'“(]+|["'”),.;]+$/g, '');
  const secret = (t, e) => { if (KNOWN.test(t) || /^-----BEGIN [A-Z ]*PRIVATE KEY/.test(t)) return t; if (t.length < 16) return ''; if (random(t) && KEYS.test(near(e))) return t; if (seed(t) && TWO.test(near(e))) return t; return ''; };
  const hide = (e, value, what) => { e.setAttribute('data-hb-secret', ''); e.hb = value; gone.push(value); if (e.hasAttribute('data-hb')) return; e.setAttribute('data-hb', String(++n)); items.push(`[${n}] ${what}`); };
  for (const e of [...document.querySelectorAll('ul,ol,table,pre,code,textarea,div,section')].filter((x) => x.textContent.length < 800 || x.tagName === 'TEXTAREA')) {
    if (e.closest('[data-hb-secret]') || !seen(e)) continue; const t = (e.tagName === 'TEXTAREA' ? e.value : e.innerText || '').trim(); const l = t.split(/\s+/).map((x) => x.replace(/^\d{1,2}[.)]$/, '')).filter(Boolean);
    if (l.length >= 4 && l.length <= 40 && l.every((x) => /^[\da-z]{4,}(-[\da-z]{3,})*$/i.test(x)) && l.filter((x) => /\d/.test(x)).length * 2 >= l.length && SPARE.test(near(e))) hide(e, t, `hidden recovery codes (${l.length})`);
  }
  for (const e of document.querySelectorAll('input:not([type=hidden]),textarea,code,pre,kbd,samp,span,p,div,td,dd,li,strong,b,output')) {
    const field = 'value' in e && /^(INPUT|TEXTAREA)$/.test(e.tagName); if (!field && e.childElementCount && !/^(CODE|PRE|KBD)$/.test(e.tagName)) continue; if (e.hasAttribute('data-hb-kept') || e.closest('[data-hb-secret]')) continue;
    const t = String(field ? e.value : e.textContent).trim(); if (t.length < 16 || t.length > 8000 || !seen(e)) continue; const whole = secret(t, e); const found = whole ? [whole] : field ? [] : t.length < 600 ? t.split(/\s+/).map(word).filter((x) => secret(x, e)) : [];
    if (found.length) { hide(e, found[0], `hidden ${seed(found[0]) && TWO.test(near(e)) ? 'setup key' : 'value'} (${found[0].length} characters)`); gone.push(...found.slice(1)); const at = items.findIndex((x) => x.startsWith(`[${e.getAttribute('data-hb')}] input`) || x.startsWith(`[${e.getAttribute('data-hb')}] text box`)); if (at >= 0) items[at] = items[at].replace(/( = ".*")?( \(disabled\))?$/, ` = (hidden value, ${found[0].length} characters)`); }
  }
  for (const e of [...document.querySelectorAll('img,canvas,svg')].filter(seen).slice(0, 60)) { const r = e.getBoundingClientRect(); if (e.hasAttribute('data-hb') || r.width < 90 || r.width > 600 || Math.abs(r.width - r.height) > 12 || !(/otpauth/i.test(e.src || '') || TWO.test(near(e)))) continue; e.setAttribute('data-hb', String(++n)); items.push(`[${n}] picture, perhaps a QR code`); }
  const parts = [...new Set(gone.flatMap((t) => [t, ...t.split(/\s*\n\s*/).filter((x) => x.length >= 8), ...(t.includes('\n') ? t.split(/\s+/).filter((x) => x.length >= 6) : [])]))].sort((a, b) => b.length - a.length); const out = (t) => parts.reduce((s, x) => s.replaceAll(x, '[hidden]'), t);
  return { n, title: out(document.title), url: out(location.href), scroll: `${Math.round(scrollY)} of ${Math.max(0, document.documentElement.scrollHeight - innerHeight)}`, items: items.map(out), from, text: out(document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').slice(0, 9000) };
}
// Runs inside the page: the value behind a number, or right after some words.
async function pick(e, after) {
  if (after) { const t = document.body.innerText; const i = t.toLowerCase().indexOf(after.toLowerCase().trim()); if (i < 0) return { none: true }; const rest = t.slice(i + after.trim().length).replace(/^[\s:]+/, '').split('\n')[0].trim();
    // A phrase of plain words is kept whole. Any other sentence is not a value, and half of it would be worse than nothing.
    if (/^(?:[a-z]{3,12} ){3,23}[a-z]{3,12}$/.test(rest)) return { value: rest }; const grouped = /^(?:[A-Z2-7]{4}[ -]){3,}[A-Z2-7]{1,4}(?![\w])/i.exec(rest)?.[0]; const first = rest.split(/\s+/)[0] || ''; return { value: grouped || (first !== rest && /^[a-z]{1,15}$/i.test(first) ? '' : first) }; }
  if (/^(IMG|CANVAS|SVG)$/i.test(e.tagName)) {
    let src = e.src || ''; for (let i = 0; i < 3 && /otpauth%/i.test(src); i++) try { src = decodeURIComponent(src); } catch { break; } const url = /otpauth:\/\/[^"'\s]+/i.exec(src)?.[0]; if (url) return { value: url };
    try { const r = globalThis.BarcodeDetector && await new BarcodeDetector({ formats: ['qr_code'] }).detect(e); if (r?.[0]?.rawValue) return { value: r[0].rawValue }; } catch { /* it cannot be read here */ } return { qr: true };
  }
  const field = /^(INPUT|TEXTAREA)$/.test(e.tagName); if (field && e.type === 'password' && !e.readOnly && !e.disabled) return { open: true };
  const now = String(field ? e.value : e.innerText ?? e.textContent).trim(); if (e.hb && now.includes(e.hb)) return { value: e.hb };
  return { value: /^otpauth:/i.test(e.href || '') ? e.href : !field && e.getAttribute('data-clipboard-text') || now, button: /^(BUTTON|SELECT)$/.test(e.tagName) && !e.getAttribute('data-clipboard-text') };
}
async function read(page) {
  await page.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 1500 }).catch(() => {});
  // Sign-in and card fields often live in a frame of another site, so the frames on the page are read too, each with its own range of numbers.
  const s = await page.evaluate(look, 0); const parts = [{ frame: page.mainFrame(), upto: s.n }]; let extra = ''; let n = s.n; let captcha = s.items.some((x) => /\] (input|text box).*captcha/i.test(x));
  for (const frame of page.frames().slice(1, 30)) {
    if (parts.length > 8) break;
    try { const box = await (await frame.frameElement()).boundingBox(); if (!box || box.width < 40 || box.height < 12) continue; if (box.height > 50 && box.y + box.height > 0 && isCaptcha(frame)) captcha = true; const f = await within(frame.evaluate(look, n)); if (!f.items.length) continue; n = f.n; parts.push({ frame, upto: n }); extra += `\n\nIn a frame from ${host(frame)}:\n${f.items.join('\n')}${f.text.trim() ? `\n${f.text.trim().slice(0, 1200)}` : ''}`; } catch { /* gone or asleep */ }
  }
  numbered.set(page, parts);
  return `Page: ${s.title}\nAddress: ${s.url}\nScrolled: ${s.scroll}${captcha ? '\nThere is a captcha on this page. That is for the user: call user_step when you have filled in the rest.' : ''}\n\nControls:\n${s.items.join('\n')}${extra}\n\nText:\n${s.text}`;
}
// A check whether somebody is a person. Those are never clicked or filled in by an agent.
const isCaptcha = (frame) => /recaptcha|hcaptcha|challenges\.cloudflare\.com|turnstile|arkoselabs|funcaptcha|captcha|geetest/i.test(frame.url()) && !/[?&]size=invisible/.test(frame.url());
const numbered = new WeakMap(); // page -> which frame has which numbers
const host = (frame) => { try { return new URL(frame.url()).host; } catch { return ''; } };
export const within = (p, ms = 3000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('Too slow.')), ms))]);
const frameOf = (page, ref) => numbered.get(page)?.find((p) => Number(ref) <= p.upto)?.frame || page.mainFrame();
const at = (page, ref) => frameOf(page, ref).locator(`[data-hb="${Number(ref)}"]`);
const target = async (page, ref) => { const l = at(page, ref); if (await l.count() !== 1) throw Object.assign(new Error('That control is gone. Read the page again.'), { gone: true }); if (isCaptcha(frameOf(page, ref)) || await l.evaluate((e) => /captcha/i.test(`${e.name || ''} ${e.id || ''} ${e.getAttribute('aria-label') || ''} ${e.placeholder || ''} ${e.labels?.[0]?.innerText || ''}`)).catch(() => false)) throw Object.assign(new Error('That is a check for people, so it is for the user. Call user_step and say what they have to do.'), { gone: true }); return l; };

// Runs inside the light browser: what on this page is for Chromium?
function wants() {
  const seen = (e) => { const s = getComputedStyle(e); return s.display !== 'none' && s.visibility !== 'hidden' && !e.closest('[hidden],[aria-hidden=true],template'); };
  if ([...document.querySelectorAll('input[type=password],input[autocomplete^=cc-],input[autocomplete=one-time-code]')].some(seen)) return 'sign in';
  if ([...document.querySelectorAll('iframe[src]')].some((e) => seen(e) && /stripe|adyen|mollie|paypal|braintree|klarna|checkout|captcha|challenge|turnstile|login|signin|accounts\./i.test(e.src))) return 'frame';
  const text = (document.body?.innerText || '').trim(); const controls = document.querySelectorAll('a[href],button,input:not([type=hidden])').length;
  if (/^(just a moment|attention required|access denied|robot check|security check)/i.test(document.title) || (text.length < 400 && /(enable|requires?|turn on) javascript|unsupported browser/i.test(text)) || (text.length < 60 && controls < 2)) return 'empty';
  return '';
}
const SLOW = 15_000;
// What the agent sees now. When the light browser falls short here, the page opens in Chromium and the agent sees that.
async function see(agent, note = '') {
  const s = await session(agent); if (!s.light) return note + await read(s.page); const at = s.page.url(); const h = urlHost(at);
  try {
    const text = await within(read(s.page), SLOW); const why = big(agent, h) ? 'known' : await within(s.page.evaluate(wants));
    if (!why) return note + text;
    if (why === 'sign in') remember(agent, h); else if (why !== 'known') hard.add(near(h));
  } catch { if (h) hard.add(near(h)); await over(s); }
  return note + await read((await session(agent, true, at)).page);
}
// It no longer answers, so it may be stuck in a page.
const over = async (s) => { if (!await within(s.page.evaluate(() => 1), 1500).catch(() => 0)) await stopLight(true); };
const AGAIN = 'This page was opened again in a fuller browser. Look whether your last step was done before you do it again. Fields are empty and the numbers are new.\n\n';
const state = () => location.href + document.body?.innerHTML + [...document.querySelectorAll('input,select,textarea')].map((e) => `${e.checked}${e.value}`);
// A button that does nothing at all probably needs more than the light browser has.
async function step(agent, act, moves) {
  const s = await session(agent); if (!s.light) { await act(s.page); return see(agent); }
  const at = s.page.url(); const was = moves && await within(s.page.evaluate(state)).catch(() => '');
  try {
    const calm = await within(act(s.page), SLOW); const now = (await session(agent)).page;
    if (!moves || calm || now !== s.page || was !== await within(now.evaluate(state))) return see(agent);
  } catch (e) { if (e.gone) throw e; await over(s); }
  hard.add(near(urlHost(at))); return AGAIN + await read((await session(agent, true, at)).page);
}

export const act = {
  async open(agent, { url }) {
    const to = await door.check(/^[a-z]+:/i.test(url) ? url : `https://${url}`); const s = await session(agent, big(agent, urlHost(to)), 'about:blank');
    if (s.light) {
      try { const r = await s.page.goto(to, { waitUntil: 'domcontentloaded', timeout: SLOW }); if (!r || r.status() < 400 || r.status() === 404) return await see(agent); } catch { await over(s); }
      hard.add(near(urlHost(to))); return read((await session(agent, true, to)).page);
    }
    await s.page.goto(to, { waitUntil: 'domcontentloaded', timeout: 30_000 }); return read(s.page);
  },
  read: (agent) => see(agent),
  click: (agent, { ref }) => step(agent, async (page) => { const l = await target(page, ref); const calm = await l.evaluate((e) => /^(TEXTAREA|SELECT)$/.test(e.tagName) || (e.tagName === 'INPUT' && !/^(button|submit|image)$/.test(e.type))); await l.click({ timeout: 8000 }); await page.waitForTimeout(400).catch(() => {}); return calm; }, true),
  type: (agent, { ref, text, submit }) => step(agent, async (page) => {
    const l = await target(page, ref);
    if (await l.evaluate((e) => e.tagName) === 'SELECT') await l.selectOption({ label: String(text) }); else await l.fill(String(text), { timeout: 8000 });
    if (submit) { await l.press('Enter'); await page.waitForTimeout(500).catch(() => {}); }
  }, submit),
  // Values from the vault. Every field is looked at first: the right site, over https, and a field that keeps the value to itself.
  async fill(agent, fields, { allowed, submit, card }) {
    if ((await session(agent)).light) { await session(agent, true); throw new Error('The page was opened again for this. Read it again for the new numbers.'); }
    const s = await session(agent); const { page } = s; const list = []; remember(agent, urlHost(page.url()));
    for (const f of fields) {
      const l = await target(page, f.ref); const u = new URL(frameOf(page, f.ref).url()); const e = await l.evaluate((x) => ({ tag: x.tagName, type: x.type || '', max: x.maxLength || 0, options: x.tagName === 'SELECT' ? [...x.options].map((o) => [o.value, o.text.trim()]) : [] }));
      if (u.protocol !== 'https:') throw new Error('This page is not secure (no https), so nothing from the vault goes into it.');
      if (!allowed(u.hostname)) throw new Error(`This vault entry is not for ${u.hostname}.`);
      if (!['INPUT', 'SELECT'].includes(e.tag) || (/password$/.test(f.field) && e.type !== 'password')) throw new Error(`Control ${f.ref} is not a field for the ${f.field}.`);
      list.push({ ...f, l, e });
    }
    if (card) s.paying = Date.now();
    for (const { l, e, field, value } of list) {
      if (e.tag === 'SELECT') { const n = Number(value); const o = e.options.find(([v, t]) => [v, t].some((x) => x === value || (/^\d+$/.test(x) && (Number(x) === n || Number(x) === n % 100)) || (field === 'month' && new RegExp(`^(0?${n}\\b|${new Date(2000, n - 1).toLocaleString('en', { month: 'short' })})`, 'i').test(x)))); if (!o) throw new Error(`The choice for the ${field} was not found.`); await l.selectOption(o[0]); }
      else { await l.evaluate((x) => x.setAttribute('data-hb-kept', '')); await l.fill(field === 'year' && e.max === 2 ? value.slice(2) : value, { timeout: 8000 }); }
    }
    if (submit) { await list.at(-1).l.press('Enter'); await page.waitForTimeout(800); }
    return read((await session(agent)).page);
  },
  async scroll(agent, { down = true }) { const { page, light } = await session(agent); if (light) { await within(page.evaluate((y) => scrollBy(0, y), down ? 700 : -700)); return see(agent); } await page.mouse.wheel(0, down ? 700 : -700); await page.waitForTimeout(300); return read(page); },
  // Reads a value from the page for the vault. It goes to the caller in the server, never to the agent.
  async grab(agent, { ref, after }) {
    const { page } = await session(agent); const main = new URL(page.url()); const frame = after ? page.mainFrame() : frameOf(page, ref); const u = new URL(frame.url()); if (main.protocol !== 'https:' || u.protocol !== 'https:') throw new Error('This page is not secure (no https), so nothing from it goes into the vault.');
    const r = after ? await within(page.evaluate(`(${pick})(null, ${JSON.stringify(String(after))})`), 8000) : await within((await target(page, ref)).evaluate(pick, ''), 8000);
    if (r.none) throw new Error('Those words are not on the page.'); if (r.qr) throw new Error('This picture cannot be read here. Look for “enter the key by hand” or “can’t scan it?” on the page, open that and save the key as text.'); if (r.open) throw new Error('That is a field to fill in, not something the page shows.'); if (r.button) throw new Error('That is a button. Give the number of the value itself.');
    return { value: String(r.value || ''), hosts: [main.hostname, u.hostname] };
  },
  // The user takes over for a moment, so the page stays open longer than usual.
  async hold(agent) { const s = await session(agent, true); s.used = Date.now() + 30 * 60_000; return urlHost(s.page.url()); },
  back: (agent) => step(agent, (page) => page.goBack({ timeout: 10_000 })),
};
export async function label(agent, ref) {
  const s = await open.get(agent.id); if (!s?.page) return '';
  return at(s.page, ref).evaluate((e) => e.closest('[data-hb-secret]') ? 'hidden value' : (e.getAttribute('aria-label') || e.innerText || e.placeholder || e.name || e.tagName).trim().slice(0, 80)).catch(() => '');
}
export const site = async (agent) => { const s = await open.get(agent.id); try { return new URL(s.page.url()).host; } catch { return ''; } };

// Where a control lives: the address of its own frame. And whether a card was filled in a short while ago.
export async function placeOf(agent, ref) { const s = await open.get(agent.id); return s?.page ? host(frameOf(s.page, ref)) : ''; }
export async function paying(agent) { const s = await open.get(agent.id)?.catch(() => null); return !!s?.paying && s.paying > Date.now() - 30 * 60_000; }

// Where the agent is now, without starting anything
export const now = async (agentId) => { const s = await open.get(agentId)?.catch(() => null); return s?.page && !s.page.isClosed() ? s.page.url() : ''; };

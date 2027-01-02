// What looks at the screen of this Mac and works the apps on it. It runs in osascript, so it needs nothing that is not on every Mac.
// It gets one question as JSON and answers with one: { do: 'state' | 'ask' | 'look' | 'press' | 'mouse' | 'type' | 'keys' | 'scroll', ... }.
export const MAC = String.raw`
ObjC.import('AppKit'); ObjC.import('CoreGraphics'); ObjC.import('ApplicationServices');
const F = { CGPreflightScreenCaptureAccess: ['bool', []], CGRequestScreenCaptureAccess: ['bool', []], AXIsProcessTrusted: ['bool', []], AXIsProcessTrustedWithOptions: ['bool', ['id']], CGSessionCopyCurrentDictionary: ['id', []],
  AXUIElementCreateApplication: ['id', ['int']], AXUIElementCopyAttributeValue: ['int', ['id', 'id', 'id*']], AXUIElementSetAttributeValue: ['int', ['id', 'id', 'id']], AXUIElementCopyActionNames: ['int', ['id', 'id*']], AXUIElementPerformAction: ['int', ['id', 'id']],
  CGWindowListCopyWindowInfo: ['id', ['unsigned int', 'unsigned int']], CGEventCreateKeyboardEvent: ['id', ['id', 'unsigned short', 'bool']], CGEventKeyboardSetUnicodeString: ['void', ['id', 'unsigned long', 'void*']] };
for (const k in F) ObjC.bindFunction(k, F[k]);
const no = (t) => { throw new Error(t); };
const plain = (v) => { try { const x = ObjC.unwrap(v); return ['string', 'number', 'boolean'].includes(typeof x) ? x : ''; } catch (e) { return ''; } };
const attr = (e, k) => { const r = Ref(); return $.AXUIElementCopyAttributeValue(e, $(k), r) === 0 ? r[0] : null; };
const word = (e, k) => String(plain(attr(e, k))).replace(/\s+/g, ' ').trim();
const actions = (e) => { const r = Ref(); try { return $.AXUIElementCopyActionNames(e, r) === 0 ? ObjC.deepUnwrap(r[0]) || [] : []; } catch (x) { return []; } };
const frameOf = (e) => { const v = attr(e, 'AXFrame'); const m = v && /x:([-\d.]+) y:([-\d.]+) w:([-\d.]+) h:([-\d.]+)/.exec(ObjC.unwrap(v.description)); return m ? { x: +m[1], y: +m[2], w: +m[3], h: +m[4] } : null; };
const locked = () => { const d = $.CGSessionCopyCurrentDictionary(); return !d || d.isNil() || !!plain(d.objectForKey('CGSSessionScreenIsLocked')); };
const state = () => ({ screen: $.CGPreflightScreenCaptureAccess(), control: $.AXIsProcessTrusted(), locked: locked() });
const screen = () => { const b = $.CGDisplayBounds($.CGMainDisplayID()); return { x: b.origin.x, y: b.origin.y, w: b.size.width, h: b.size.height }; };
// From front to back, without menus, the Dock and small helpers
const windows = () => (ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(16, 0)) || []).filter((w) => w.kCGWindowLayer === 0 && w.kCGWindowIsOnscreen && w.kCGWindowBounds.Width > 120 && w.kCGWindowBounds.Height > 80 && w.kCGWindowOwnerName !== 'loginwindow').map((w) => ({ id: w.kCGWindowNumber, pid: w.kCGWindowOwnerPID, app: w.kCGWindowOwnerName, title: w.kCGWindowName || '', x: w.kCGWindowBounds.X, y: w.kCGWindowBounds.Y, w: w.kCGWindowBounds.Width, h: w.kCGWindowBounds.Height }));
const running = () => ObjC.unwrap($.NSWorkspace.sharedWorkspace.runningApplications).filter((a) => a.activationPolicy === 0 || Number(a.activationPolicy) === 0).map((a) => ({ ref: a, name: String(plain(a.localizedName)), pid: Number(a.processIdentifier) }));
function appOf(name, list) {
  const all = running().filter((a) => a.name !== 'loginwindow');
  if (name) { const n = name.toLowerCase(); return all.find((a) => a.name.toLowerCase() === n) || all.find((a) => a.name.toLowerCase().includes(n)) || no('No open app has that name. Open: ' + all.map((a) => a.name).join(', ') + '.'); }
  const front = Number($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier); return all.find((a) => a.pid === front) || all.find((a) => list[0] && a.pid === list[0].pid) || null;
}
// The window an app works in, as the system sees it
function windowOf(pid) {
  const el = $.AXUIElementCreateApplication(pid); const isWin = (e) => e && word(e, 'AXRole') === 'AXWindow'; for (const k of ['AXFocusedWindow', 'AXMainWindow']) { const w = attr(el, k); if (isWin(w)) return w; }
  const l = attr(el, 'AXWindows'); for (let i = 0; l && i < Number(l.count); i++) if (isWin(l.objectAtIndex(i))) return l.objectAtIndex(i); return null;
}
const KINDS = { AXButton: 'button', AXTextField: 'text field', AXTextArea: 'text area', AXCheckBox: 'checkbox', AXRadioButton: 'radio button', AXPopUpButton: 'menu button', AXMenuButton: 'menu button', AXComboBox: 'combo box', AXLink: 'link', AXSlider: 'slider', AXStaticText: 'text', AXHeading: 'heading', AXMenuItem: 'menu item', AXMenuBarItem: 'menu', AXTabGroup: 'tabs', AXCell: 'cell', AXRow: 'row', AXImage: 'picture', AXDisclosureTriangle: 'triangle', AXIncrementor: 'stepper', AXSearchField: 'search field' };
// Always in the same order, so a number means the same thing a moment later.
function controls(win, most) {
  const out = []; const queue = [win]; const from = Date.now(); let seen = 0;
  while (queue.length && out.length < most && seen < 2500 && Date.now() - from < 8000) {
    const e = queue.shift(); seen++; const role = word(e, 'AXRole'); if (role === 'AXApplication' || role === 'AXMenuBar') continue;
    const kind = KINDS[role]; const acts = kind || role !== 'AXGroup' ? actions(e) : []; const can = acts.includes('AXPress');
    if (e !== win && (kind || can) && !['AXTabGroup'].includes(role)) {
      const secret = word(e, 'AXSubrole') === 'AXSecureTextField'; const value = secret ? '(hidden)' : word(e, 'AXValue'); const label = word(e, 'AXTitle') || word(e, 'AXDescription') || word(e, 'AXPlaceholderValue') || word(e, 'AXHelp'); const f = frameOf(e);
      if (f && f.w > 1 && f.h > 1 && (label || value || can)) out.push({ el: e, role, kind: kind || role.replace(/^AX/, '').toLowerCase(), label: label.slice(0, 80), value: value.slice(0, 120), can, ...f });
    }
    if (can && role === 'AXButton') continue; const kids = attr(e, 'AXChildren'); if (kids) for (let i = 0; i < Math.min(400, Number(kids.count)); i++) queue.push(kids.objectAtIndex(i));
  }
  return out;
}
const MOST = 180;
function look(q) {
  const s = state(); const list = windows(); const shown = [...new Set(list.map((w) => w.app + (w.title ? ' - ' + w.title : '')))].slice(0, 20);
  if (q.whole) return { ...s, whole: true, ...screen(), windows: shown, controls: [] };
  const app = appOf(q.app, list); if (!app) return { ...s, none: true, windows: shown, apps: running().map((a) => a.name), controls: [] };
  const win = s.control && !s.locked ? windowOf(app.pid) : null; const f = win && frameOf(win); const mine = list.filter((w) => w.pid === app.pid); const w = (f && mine.find((x) => Math.abs(x.x - f.x) < 3 && Math.abs(x.y - f.y) < 3 && Math.abs(x.w - f.w) < 3 && Math.abs(x.h - f.h) < 3)) || mine[0];
  const at = f || w; if (!at) return { ...s, app: app.name, pid: app.pid, none: true, windows: shown, controls: [] };
  return { ...s, app: app.name, pid: app.pid, id: w ? w.id : 0, title: (win && word(win, 'AXTitle')) || (w ? w.title : ''), x: at.x, y: at.y, w: at.w, h: at.h, windows: shown, controls: win ? controls(win, MOST).map(({ el, ...c }) => c) : [] };
}
const same = (q) => { const win = windowOf(q.pid) || no('That window is gone. Look again.'); const c = controls(win, MOST)[q.n - 1]; if (!c || c.role !== q.role || c.label !== q.label) no('That control is not there any more. Look again.'); return c; };
// Behind the lock macOS shows pictures of windows but no controls, and the mouse and the keys would go to the lock screen.
function ready(pid) {
  if (!$.AXIsProcessTrusted()) no('macOS does not let Qowdi control this computer yet. The user can allow it on the page of this agent, under Server access.');
  if (locked()) no('The screen of this computer is locked, so nothing can be clicked or typed. Files and commands still work. The user has to unlock it for this.');
  const a = pid && running().find((x) => x.pid === pid); if (a && Number($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier) !== pid) { a.ref.activateWithOptions(3); delay(0.35); }
}
const B = { left: [$.kCGEventLeftMouseDown, $.kCGEventLeftMouseUp, $.kCGMouseButtonLeft, $.kCGEventLeftMouseDragged], right: [$.kCGEventRightMouseDown, $.kCGEventRightMouseUp, $.kCGMouseButtonRight, $.kCGEventRightMouseDragged] };
const point = (type, x, y, button, count) => { const e = $.CGEventCreateMouseEvent($(), type, $.CGPointMake(x, y), button); if (count) $.CGEventSetIntegerValueField(e, $.kCGMouseEventClickState, count); $.CGEventPost($.kCGHIDEventTap, e); };
function mouse(q) {
  ready(q.pid); const [down, up, button, drag] = B[q.button] || B.left;
  point($.kCGEventMouseMoved, q.x, q.y, button); delay(0.05);
  if (q.toX !== undefined) { point(down, q.x, q.y, button, 1); for (let i = 1; i <= 12; i++) { delay(0.02); point(drag, q.x + (q.toX - q.x) * i / 12, q.y + (q.toY - q.y) * i / 12, button, 1); } delay(0.05); point(up, q.toX, q.toY, button, 1); return { ok: true }; }
  for (let i = 1; i <= (q.times || 1); i++) { point(down, q.x, q.y, button, i); delay(0.03); point(up, q.x, q.y, button, i); delay(0.05); } return { ok: true };
}
function press(q) { ready(0); const c = same(q); if (c.can && (q.times || 1) === 1 && q.button !== 'right' && $.AXUIElementPerformAction(c.el, $('AXPress')) === 0) return { ok: true }; return mouse({ ...q, x: c.x + c.w / 2, y: c.y + c.h / 2 }); }
const send = (e) => $.CGEventPost($.kCGHIDEventTap, e);
function type(q) {
  ready(q.pid); if (q.n) { const c = same(q); if ($.AXUIElementSetAttributeValue(c.el, $('AXFocused'), $(true)) !== 0) mouse({ pid: q.pid, x: c.x + c.w / 2, y: c.y + c.h / 2 }); delay(0.15); }
  if (q.clear) keys({ keys: 'cmd+a', pid: q.pid });
  for (const part of Array.from(q.text.replace(/\r\n?/g, '\n'))) {
    const code = part === '\n' ? 36 : part === '\t' ? 48 : 0;
    for (const down of [true, false]) { const e = $.CGEventCreateKeyboardEvent($(), code, down); if (!code) { const d = $(part).dataUsingEncoding($.NSUTF16LittleEndianStringEncoding); $.CGEventKeyboardSetUnicodeString(e, part.length, d.bytes); } $.CGEventSetFlags(e, 0); send(e); } delay(0.006);
  }
  return { ok: true };
}
const CODES = { a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17, 1: 18, 2: 19, 3: 20, 4: 21, 6: 22, 5: 23, '=': 24, 9: 25, 7: 26, '-': 27, 8: 28, 0: 29, ']': 30, o: 31, u: 32, '[': 33, i: 34, p: 35, enter: 36, return: 36, l: 37, j: 38, "'": 39, k: 40, ';': 41, '\\': 42, ',': 43, '/': 44, n: 45, m: 46, '.': 47, tab: 48, space: 49, backspace: 51, delete: 51, esc: 53, escape: 53, f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111, home: 115, pageup: 116, forwarddelete: 117, end: 119, pagedown: 121, left: 123, right: 124, down: 125, up: 126 };
const MODS = { cmd: 0x100000, command: 0x100000, shift: 0x20000, alt: 0x80000, option: 0x80000, ctrl: 0x40000, control: 0x40000, fn: 0x800000 };
function keys(q) {
  ready(q.pid);
  for (const one of q.keys.toLowerCase().trim().split(/\s+/)) { const parts = one === '+' ? ['+'] : one.split('+'); const key = parts.pop(); const code = CODES[key]; if (code === undefined) no('There is no key called ' + key + '.'); let flags = 0; for (const m of parts) { if (!MODS[m]) no('There is no key called ' + m + '.'); flags |= MODS[m]; }
    for (const down of [true, false]) { const e = $.CGEventCreateKeyboardEvent($(), code, down); $.CGEventSetFlags(e, flags); send(e); delay(0.02); } delay(0.08); }
  return { ok: true };
}
function scroll(q) { ready(q.pid); point($.kCGEventMouseMoved, q.x, q.y, 0); delay(0.05); let left = Math.abs(q.lines); while (left > 0) { const n = Math.min(5, left); left -= n; $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateScrollWheelEvent2($(), 1, 1, q.lines > 0 ? -n : n, 0, 0)); delay(0.03); } return { ok: true }; }
function ask() { const o = $.NSDictionary.dictionaryWithObjectForKey($(true), $('AXTrustedCheckOptionPrompt')); $.AXIsProcessTrustedWithOptions(o); $.CGRequestScreenCaptureAccess(); return state(); }
function run(argv) { const q = JSON.parse(argv[0]); try { return JSON.stringify({ state, ask, look, press, mouse, type, keys, scroll }[q.do](q)); } catch (e) { return JSON.stringify({ error: String(e.message || e) }); } }
`;

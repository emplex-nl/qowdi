import { useEffect } from 'react';

// Keeps the app exactly as tall as the space above the on-screen keyboard, and moves with the keyboard.
// Android shrinks the page by itself (interactive-widget in index.html), so there this only follows.
// iOS covers the page instead, and says so late. So the height of the keyboard is remembered:
// the next time a field gets the focus the app starts to move at the same moment as the keyboard.
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const PHONE = /iPhone|iPod/.test(navigator.userAgent);
const root = document.documentElement;
// Pinching to zoom works everywhere. Only iOS also zooms in by itself on a field, which this stops; it allows pinching all the same.
if (IOS) { const m = document.querySelector('meta[name=viewport]'); if (m) m.content = m.content.replace('initial-scale=1,', 'initial-scale=1, maximum-scale=1,'); }
// On the home screen of an iPhone the app runs under the status bar, but iOS leaves that strip out of the height.
const tall = () => (PHONE && navigator.standalone && innerWidth === screen.width && screen.height - innerHeight < 80 && inset() > 0 ? screen.height : 0);
const inset = () => { const e = document.createElement('i'); e.style.cssText = 'position:fixed;visibility:hidden;height:env(safe-area-inset-top)'; document.body.append(e); const h = e.offsetHeight; e.remove(); return h; };
const TYPES = /^(text|search|email|password|url|tel|number|)$/;
const types = (e) => !!e && !e.disabled && (e.isContentEditable || e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && TYPES.test(e.type)));

export function useKeyboardViewport() {
  useEffect(() => {
    const vv = window.visualViewport; if (!vv) return;
    let full = 0; let width = 0; let strip = false; let open = false; let raf = 0; let hold = 0; let quiet = 0; let timer; let from = null;
    const slot = () => `keyboard-${Math.round(width)}`;
    const size = (height, up) => { root.style.setProperty('--app-h', `${Math.round(height)}px`); root.classList.toggle('kb', up); open = up; };
    const update = () => {
      raf = 0; if (vv.scale > 1.01) return;
      if (vv.width !== width) { width = vv.width; full = 0; strip = false; root.classList.remove('strip'); }
      full = Math.max(full, vv.height, innerHeight, strip ? 0 : tall()); // the height of the status bar can come in a moment after the start
      // The taller page makes innerHeight grow as well, so once it is needed it stays until the phone turns.
      strip ||= full > innerHeight && !!navigator.standalone; root.classList.toggle('strip', strip); const gap = full - vv.height; const up = gap > 120;
      // The app has moved ahead of the keyboard: wait until the keyboard is there too.
      if (performance.now() < hold && up !== open) return;
      if (up && IOS) localStorage[slot()] = Math.round(gap);
      size(up || full - vv.height > 80 ? vv.height : full, up); root.style.setProperty('--full-h', `${Math.round(full)}px`);
      // iOS pushes the page up to show the field. The field is already in view, so put the page back.
      if (scrollY) scrollTo(0, 0); if (performance.now() < quiet) return; root.style.setProperty('--app-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
    };
    const soon = () => { raf ||= requestAnimationFrame(update); };
    // The first keyboard after a start can take more than a second. Going back down in between would look like a stumble.
    const ahead = (up, height) => { const wait = up ? 1600 : 700; quiet = performance.now() + 700; hold = quiet - 700 + wait; size(height, up); clearTimeout(timer); timer = setTimeout(() => { update(); timer = setTimeout(update, wait - 680); }, 720); };
    const onIn = (e) => { const el = e.target; if (!types(el)) return;
      // iOS slides the whole page to a field that is low on the screen. For this one moment the field seems to be at the top, so the page stays put.
      if (!open) { const was = el.style.transform; el.style.transform = 'translateY(-2000px)'; requestAnimationFrame(() => { el.style.transform = was; }); }
      const known = Number(localStorage[slot()]) || (PHONE && full > width ? full * .45 : 0); const form = el.closest('.page, .door, [role=dialog]'); if (known && !open) ahead(true, full - known);
      if (form) setTimeout(() => document.activeElement === el && el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 330); };
    const onOut = () => setTimeout(() => { if (open && !types(document.activeElement)) ahead(false, full); });
    // Pulling the conversation down puts the keyboard away, as in Messages. The iPhone app does this by itself.
    const onDown = (e) => { from = open && !window.qowdiApp && e.touches.length === 1 && !types(e.target) && !e.target.closest('.page, .door, [role=dialog]') ? e.touches[0].clientY : null; };
    const onMove = (e) => { if (from !== null && e.touches[0].clientY - from > 60) { from = null; document.activeElement?.blur(); } };
    const pinch = (e) => e.preventDefault();
    update(); vv.addEventListener('resize', soon); vv.addEventListener('scroll', soon); addEventListener('orientationchange', soon);
    const ios = [['focusin', onIn], ['focusout', onOut], ['touchstart', onDown, { passive: true }], ['touchmove', onMove, { passive: true }], ['gesturestart', pinch, { passive: false }]];
    if (IOS) { root.classList.add('ios'); for (const [n, f, o] of ios) document.addEventListener(n, f, o); }
    return () => {
      vv.removeEventListener('resize', soon); vv.removeEventListener('scroll', soon); removeEventListener('orientationchange', soon); for (const [n, f, o] of ios) document.removeEventListener(n, f, o);
      cancelAnimationFrame(raf); clearTimeout(timer); root.classList.remove('kb'); root.style.removeProperty('--app-h'); root.style.removeProperty('--full-h'); root.style.removeProperty('--app-top');
    };
  }, []);
}

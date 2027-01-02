// Everybody on the page looks at the pointer, as in the app. Without one they look at the middle of the screen while you scroll.
const all = [...document.querySelectorAll('.q, .face')]; const seen = new Set(); const calm = matchMedia('(prefers-reduced-motion: reduce)'); let to = null; let due = 0;
const gaze = (el, x, y) => { const s = el.style; s.setProperty('--x', `${x}px`); s.setProperty('--y', `${y}px`); };
function look() {
  due = 0; const at = [...seen].map((el) => [el, el.getBoundingClientRect()]); // measure first, then write
  for (const [el, b] of at) { const x = (to ? to[0] : innerWidth / 2) - b.x - b.width / 2; const y = (to ? to[1] : innerHeight / 2) - b.y - b.height / 2; const d = Math.hypot(x, y) || 1; const far = Math.min(1, d / 140) * (el.matches('.q') ? 6 : 3.4); gaze(el, (x / d) * far, (y / d) * far); }
}
const soon = () => { due ||= requestAnimationFrame(look); };
const near = new IntersectionObserver((l) => { for (const e of l) e.isIntersecting ? seen.add(e.target) : seen.delete(e.target); soon(); }); for (const el of all) near.observe(el);
addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; to = [e.clientX, e.clientY]; soon(); }, { passive: true });
if (!calm.matches) addEventListener('scroll', soon, { passive: true });

// The screen that stays: the step in the middle of the page says what it shows.
const stage = document.querySelector('.stage'); const win = stage.querySelector('.win'); const steps = [...document.querySelectorAll('.step')]; const phone = stage.querySelector('.phone .view');
phone.append(stage.querySelector('.roll').cloneNode(true)); const rolls = [...stage.querySelectorAll('.roll')]; let at = 0; let yes;
function place() {
  const width = stage.offsetWidth; stage.style.setProperty('--wide', stage.parentElement.parentElement.offsetWidth / width);
  for (const roll of rolls) {
    const last = roll.children[Math.min(at, 3) - 1 + (at === 5)]; if (!last) continue; const gap = at === 5 ? Math.min(0, roll.querySelector('.done').offsetHeight - roll.querySelector('.either').offsetHeight) : 0; // the answer is lower than the question it replaces
    roll.style.setProperty('--gap', `${gap}px`); roll.style.setProperty('--up', `${Math.min(0, roll.parentElement.clientHeight - last.offsetTop - last.offsetHeight - gap - 16)}px`);
  }
}
function show(n) {
  if (n === at) return; clearTimeout(yes); at = n; stage.dataset.at = n; win.classList.toggle('news', n === 2);
  for (const roll of rolls) [...roll.children].forEach((g, i) => g.classList.toggle('in', i < Math.min(n, 3) || (i === 3 && n === 5)));
  // Step three asks, and a moment later you said yes.
  stage.classList.remove('press'); stage.classList.toggle('yes', n > 3); if (n === 3) yes = setTimeout(() => { stage.classList.add('press'); yes = setTimeout(() => { stage.classList.remove('press'); stage.classList.add('yes'); }, 260); }, 3200);
  place();
}
const wide = matchMedia('(min-width: 821px)'); let middle;
const watch = () => { middle?.disconnect(); const line = wide.matches ? 50 : 72; middle = new IntersectionObserver((l) => { const e = l.find((x) => x.isIntersecting); if (e) show(steps.indexOf(e.target) + 1); }, { rootMargin: `-${line}% 0px -${100 - line}% 0px` }); for (const s of steps) middle.observe(s); };
watch(); wide.addEventListener('change', watch); new ResizeObserver(place).observe(stage); show(1);

// The code session starts when you get there.
const desk = document.querySelector('.desk'); [...desk.querySelector('.session').children].forEach((el, i) => el.style.setProperty('--n', i + 1));
if (desk.getBoundingClientRect().top > innerHeight) { desk.classList.add('wait'); const go = new IntersectionObserver((l) => { if (l.some((e) => e.isIntersecting)) { desk.classList.remove('wait'); go.disconnect(); } }, { rootMargin: '0px 0px -35% 0px' }); go.observe(desk); }
// And the app it made is the real one: the recipe of the demo, for one to four cups.
const $ = (id) => document.getElementById(id); const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; const TOTAL = 180; let cups = 2; let began = 0; let timer;
function pour() {
  const s = began ? Math.min(TOTAL, Math.floor((Date.now() - began) / 1000)) : 0; const plan = [[0, .12], [45, .44], [90, .44], [135, 0]].map(([from, part]) => [from, Math.round(250 * cups * part)]); const now = plan.findLastIndex(([from]) => s >= from); const rows = [...$('pour-plan').children]; const end = s === TOTAL;
  $('cups').textContent = cups === 1 ? '1 cup' : `${cups} cups`; for (const b of document.querySelectorAll('[data-cup]')) b.disabled = cups + Number(b.dataset.cup) < 1 || cups + Number(b.dataset.cup) > 4;
  rows.forEach((r, i) => { r.classList.toggle('at', i === now); r.lastElementChild.textContent = plan[i][1] ? `${plan[i][1]} g` : ''; });
  $('pour-step').textContent = end ? 'Enjoy' : rows[now].children[1].textContent; $('pour-clock').textContent = clock(s); $('pour-now').textContent = end ? 'Your coffee is ready' : plan[now][1] ? `Pour ${plan[now][1]} g` : 'Nothing to pour'; $('pour-go').textContent = began ? 'Start over' : 'Start'; if (end) clearInterval(timer);
}
for (const b of document.querySelectorAll('[data-cup]')) b.onclick = () => { cups += Number(b.dataset.cup); pour(); };
$('pour-go').onclick = () => { clearInterval(timer); began = began ? 0 : Date.now(); if (began) timer = setInterval(pour, 250); pour(); };

const copy = $('copy'); const line = $('line');
copy.onclick = async () => {
  try { await navigator.clipboard.writeText(line.textContent); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1600); } catch { getSelection().selectAllChildren(line); }
};

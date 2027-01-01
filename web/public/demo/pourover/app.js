import { recipe, stepAt, TOTAL } from './recipe.js';

const el = (id) => document.getElementById(id);
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
let cups = Number(localStorage.cups) || 2;
let plan = recipe(cups);
let started = 0;
let timer;

const second = () => started ? Math.min(TOTAL, Math.floor((Date.now() - started) / 1000)) : 0;

function draw() {
  const s = second();
  const at = stepAt(plan, s);
  const { name, grams } = plan[at];
  el('cups').textContent = cups === 1 ? '1 cup' : `${cups} cups`;
  el('step').textContent = s === TOTAL ? 'Enjoy' : name;
  el('clock').textContent = clock(s);
  el('pour').textContent = s === TOTAL ? 'Your coffee is ready' : grams ? `Pour ${grams} g` : 'Nothing to pour';
  el('go').textContent = started ? 'Start over' : 'Start';
  el('plan').replaceChildren(...plan.map((p, i) => {
    const end = plan[i + 1]?.at ?? TOTAL;
    const li = document.createElement('li');
    if (i === at) li.className = 'now-at';
    li.style.setProperty('--done', `${Math.max(0, Math.min(1, (s - p.at) / (end - p.at))) * 100}%`);
    for (const t of [clock(p.at), p.name, p.grams ? `${p.grams} g` : '']) li.append(Object.assign(document.createElement('span'), { textContent: t }));
    return li;
  }));
  if (s === TOTAL) clearInterval(timer);
}

el('go').onclick = () => {
  clearInterval(timer);
  started = started ? 0 : Date.now();
  if (started) timer = setInterval(draw, 250);
  draw();
};
for (const b of document.querySelectorAll('[data-step]')) b.onclick = () => {
  cups = Math.max(1, Math.min(4, cups + Number(b.dataset.step)));
  localStorage.cups = cups;
  plan = recipe(cups);
  draw();
};
draw();

// The eyes of the Q follow the pointer, as they do in the app.
const marks = [...document.querySelectorAll('.q')];
addEventListener('pointermove', (e) => {
  for (const el of marks) {
    const b = el.getBoundingClientRect(); const x = e.clientX - b.x - b.width * .46; const y = e.clientY - b.y - b.height * .46; const d = Math.hypot(x, y) || 1; const far = Math.min(1, d / 140) * 6;
    el.style.setProperty('--x', `${(x / d) * far}px`); el.style.setProperty('--y', `${(y / d) * far}px`);
  }
}, { passive: true });
const copy = document.getElementById('copy'); const line = document.getElementById('line');
copy.onclick = async () => {
  try { await navigator.clipboard.writeText(line.textContent); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1600); } catch { getSelection().selectAllChildren(line); }
};

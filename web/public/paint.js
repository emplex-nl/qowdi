// Runs before the page is drawn, so a theme never flashes. What it reads was stored by paint() in lib.js.
try {
  const mode = localStorage.theme || 'dark'; const kind = mode === 'system' ? matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark' : mode === 'light' ? 'light' : 'dark';
  const skin = localStorage[`${kind}Skin`]; const page = document.documentElement; page.dataset.theme = kind; if (skin) page.dataset.skin = skin;
  document.querySelector('meta[name=theme-color]').content = skin && localStorage.bar || (kind === 'dark' ? '#000000' : matchMedia('(min-width: 821px)').matches ? '#f4f4f4' : '#ffffff');
} catch { /* without storage it starts dark, like the page itself */ }

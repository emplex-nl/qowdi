// The themes next to Qowdi's own, which is the empty name. Their colours and shape live in skins.css.
export const THEMES = {
  light: [['', 'Qowdi'], ['tokyo-night-day', 'Tokyo Night Day'], ['catppuccin-latte', 'Catppuccin Latte'], ['material-lighter', 'Material Lighter'], ['nord-light', 'Nord Light'], ['gruvbox-light', 'Gruvbox Light'], ['rose-pine-dawn', 'Rosé Pine Dawn'], ['solarized-light', 'Solarized Light'], ['github-light', 'GitHub Light'], ['everforest-light', 'Everforest Light'], ['kanagawa-lotus', 'Kanagawa Lotus'], ['one-light', 'One Light'], ['light-owl', 'Light Owl'], ['flexoki-light', 'Flexoki Light']],
  dark: [['', 'Qowdi'], ['tokyo-night', 'Tokyo Night'], ['catppuccin-mocha', 'Catppuccin Mocha'], ['material-ocean', 'Material Ocean'], ['nord', 'Nord'], ['gruvbox-dark', 'Gruvbox Dark'], ['rose-pine', 'Rosé Pine'], ['dracula', 'Dracula'], ['solarized-dark', 'Solarized Dark'], ['github-dark', 'GitHub Dark'], ['everforest-dark', 'Everforest Dark'], ['kanagawa-wave', 'Kanagawa Wave'], ['one-dark', 'One Dark'], ['night-owl', 'Night Owl']],
};
export const MODES = [['light', 'Light'], ['dark', 'Dark'], ['system', 'Follow system']];
// Whatever was stored, only a theme and a mode that exist come out. Dark is where Qowdi starts.
const known = (kind, id) => THEMES[kind].some(([x]) => x === id) ? id : '';
export const tidy = (look) => ({ mode: MODES.some(([m]) => m === look?.mode) ? look.mode : 'dark', light: known('light', look?.light), dark: known('dark', look?.dark) });
export const shown = ({ mode }, sunny) => mode === 'system' ? sunny ? 'light' : 'dark' : mode;

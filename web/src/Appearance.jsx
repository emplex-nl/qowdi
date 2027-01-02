import { Segmented } from '@lobehub/ui';
import { choose, useStore } from './lib.js';
import { MODES, THEMES } from './themes.js';
import './appearance.css';

// A small Qowdi, drawn with the real colours and corners of a theme
const Mini = ({ kind, id }) => <span className="mini" data-theme={kind} data-skin={id || undefined} aria-hidden="true"><span className="mini-side"><i /><i className="on" /><i /><i /></span><span className="mini-card"><b>Aa</b><i className="mini-mine" /><i /><i className="short" /><span className="mini-box"><i className="mini-go" /></span></span></span>;
// Picking a theme shows it, except when the device decides between light and dark
const Group = ({ kind, title }) => {
  const look = useStore((s) => s.look);
  return <section><h2 id={`${kind}-themes`}>{title}</h2><div className="skins" role="radiogroup" aria-labelledby={`${kind}-themes`}>{THEMES[kind].map(([id, name]) => <label key={id} className="skin"><input type="radio" className="sr" name={`${kind}-theme`} checked={look[kind] === id} onChange={() => choose({ [kind]: id, ...(look.mode !== 'system' && { mode: kind }) })} /><Mini kind={kind} id={id} /><span className="cut">{name}</span></label>)}</div></section>;
};
export function Appearance() {
  const mode = useStore((s) => s.look.mode);
  return <><Segmented aria-label="Light or dark" value={mode} onChange={(mode) => choose({ mode })} options={MODES.map(([value, label]) => ({ value, label }))} style={{ justifySelf: 'start' }} /><Group kind="light" title="Light theme" /><Group kind="dark" title="Dark theme" /></>;
}

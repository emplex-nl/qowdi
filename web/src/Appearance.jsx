import { Segmented } from '@lobehub/ui';
import { Face } from './Face.jsx';
import { attempt, choose, patch, store, useStore } from './lib.js';
import { MODES, THEMES } from './themes.js';
import './appearance.css';

// A small Qowdi, drawn with the real colours and corners of a theme
const Mini = ({ kind, id }) => <span className="mini" data-theme={kind} data-skin={id || undefined} aria-hidden="true"><span className="mini-side"><i /><i className="on" /><i /><i /></span><span className="mini-card"><b>Aa</b><i className="mini-mine" /><i /><span className="mini-box"><i className="mini-go" /></span></span></span>;
// Picking a theme shows it, except when the device decides between light and dark
const Group = ({ kind, title }) => {
  const look = useStore((s) => s.look);
  return <section><h2 id={`${kind}-themes`}>{title}</h2><div className="skins" role="radiogroup" aria-labelledby={`${kind}-themes`}>{THEMES[kind].map(([id, name]) => <label key={id} className="skin"><input type="radio" className="sr" name={`${kind}-theme`} checked={look[kind] === id} onChange={() => choose({ [kind]: id, ...(look.mode !== 'system' && { mode: kind }) })} /><Mini kind={kind} id={id} /><span className="cut">{name}</span></label>)}</div></section>;
};
// Which maker opens for a new agent or a changed avatar. Agents that are there keep the face they have.
const STYLES = [['lobe', 'Lobe', [{ shape: 'cat', color: 'orange' }, { shape: 'lobot', color: 'geekblue' }, { shape: 'sprout', color: 'green' }]],
  ['openbot', 'OpenBot', [{ kind: 'openbot', shape: 'circle', color: '#3b93f0', eyes: 'happy' }, { kind: 'openbot', shape: 'squircle', color: '#0a0a0c', eyes: 'neutral' }, { kind: 'openbot', shape: 'ghost', color: '#e152b0', eyes: 'curious' }]],
  ['advanced', 'Advanced', ['mug #ff6a1a fluffy', 'rocket #1f7cf2 glass', 'star #f8a01c fluffy'].map((x) => { const [shape, color, finish] = x.split(' '); return { kind: 'advanced', shape, color, finish, eyes: '#1a1a1a', mood: 'neutral', depth: 6 }; })]];
const Avatars = () => {
  const now = useStore((s) => s.me.user.faces) || 'lobe'; const put = (faces) => { const { me } = store.get(); store.set({ me: { ...me, user: { ...me.user, faces } } }); };
  return <section><h2 id="avatar-style">Avatars</h2><p className="muted small" id="avatar-note">Used for new agents and when you change an avatar. The agents you have keep theirs.</p><div className="skins casts" role="radiogroup" aria-labelledby="avatar-style" aria-describedby="avatar-note">{STYLES.map(([id, name, faces]) => <label key={id} className="skin"><input type="radio" className="sr" name="avatar-style" checked={now === id} onChange={async () => { put(id); if (!await attempt(() => patch('me', { faces: id }))) put(now); }} /><span className="mini" aria-hidden="true">{faces.map((look, i) => <Face key={i} look={look} size={34} />)}</span><span className="cut">{name}</span></label>)}</div></section>;
};
export function Appearance() {
  const mode = useStore((s) => s.look.mode);
  return <><Segmented aria-label="Light or dark" value={mode} onChange={(mode) => choose({ mode })} options={MODES.map(([value, label]) => ({ value, label }))} style={{ justifySelf: 'start' }} /><Group kind="light" title="Light theme" /><Group kind="dark" title="Dark theme" /><Avatars /></>;
}

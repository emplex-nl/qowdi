import { FitAddon } from '@xterm/addon-fit';
import { Terminal as Xterm } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef, useState } from 'react';
import { call, del, post, useStore } from './lib.js';
import { Btn, Calm, Icon, IconButton } from './ui.jsx';

// The terminal's own colours, readable on the card in light and dark
const DARK = { foreground: '#e6e6e6', cursor: '#e6e6e6', selectionBackground: '#3f4a5a', black: '#3b3b3b', red: '#ff7b72', green: '#7ee787', yellow: '#e3b341', blue: '#79c0ff', magenta: '#d2a8ff', cyan: '#76e3ea', white: '#d0d0d0', brightBlack: '#8b8b8b', brightRed: '#ffa198', brightGreen: '#9ff0a9', brightYellow: '#f2cc60', brightBlue: '#a5d6ff', brightMagenta: '#e2c5ff', brightCyan: '#a5f0f5', brightWhite: '#ffffff' };
const LIGHT = { foreground: '#1f1f1f', cursor: '#1f1f1f', selectionBackground: '#cfe0f7', black: '#1f1f1f', red: '#b42318', green: '#116329', yellow: '#7d4e00', blue: '#0550ae', magenta: '#7c3aed', cyan: '#0f6674', white: '#5c5c5c', brightBlack: '#6b6b6b', brightRed: '#a40e26', brightGreen: '#0f5323', brightYellow: '#633c01', brightBlue: '#0a3069', brightMagenta: '#6639ba', brightCyan: '#0b4f5a', brightWhite: '#3d3d3d' };

export default function Terminal({ thread: { id, online, folder } }) {
  const box = useRef(); const term = useRef(); const theme = useStore((s) => s.theme); const skin = useStore((s) => s.skin); const [round, setRound] = useState(0); const [over, setOver] = useState('');
  const colours = () => { const css = getComputedStyle(box.current); const of = (n) => css.getPropertyValue(n).trim(); const own = of('--ansi').split(/\s+/); return { ...(theme === 'light' ? LIGHT : DARK), ...(own.length === 16 && { ...Object.fromEntries(Object.keys(DARK).slice(3).map((k, i) => [k, own[i]])), foreground: of('--ink'), cursor: of('--accent'), selectionBackground: of('--pick') }), background: of('--card') }; };
  const even = () => skin ? 4.5 : 1; // palettes are published with tones that are hard to read, xterm shifts those
  useEffect(() => { if (term.current) { term.current.options.theme = colours(); term.current.options.minimumContrastRatio = even(); } }, [theme, skin]);
  useEffect(() => {
    const t = term.current = new Xterm({ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13, lineHeight: 1.25, cursorBlink: !matchMedia('(prefers-reduced-motion: reduce)').matches, scrollback: 5000, macOptionIsMeta: true, minimumContrastRatio: even(), theme: colours() }); const fit = new FitAddon(); t.loadAddon(fit); t.open(box.current); fit.fit(); t.focus();
    const c = new AbortController(); let gone = false; setOver('');
    // Keys go one package at a time, so they arrive in the order you typed them.
    let wait = ''; let size = null; let busy = false; let live = false;
    const flush = async () => { if (busy || !live) return; busy = true; try { while ((wait || size) && !gone) { const b = { ...(wait && { text: wait }), ...size }; wait = ''; size = null; await post(`code/${id}/terminal`, b); } } catch { /* the stream tells when it is over */ } busy = false; };
    t.onData((d) => { wait += d; flush(); }); t.onResize((s) => { size = { cols: s.cols, rows: s.rows }; flush(); });
    const watch = new ResizeObserver(() => { if (box.current?.offsetWidth) fit.fit(); }); watch.observe(box.current);
    (async () => {
      try { const r = await call('GET', `code/${id}/terminal?cols=${t.cols}&rows=${t.rows}`, undefined, { signal: c.signal }); live = true; size = { cols: t.cols, rows: t.rows }; flush(); const read = r.body.getReader(); for (;;) { const { done, value } = await read.read(); if (done) break; t.write(value); } if (!gone) setOver('The terminal ended'); }
      catch (e) { if (!gone) setOver(e.status ? e.message : 'The connection dropped'); }
    })();
    return () => { gone = true; c.abort(); watch.disconnect(); t.dispose(); term.current = null; };
  }, [id, round]);
  const again = () => setRound((n) => n + 1);
  useEffect(() => { if (online && over) again(); }, [online]); // its computer is back
  return <><div className="apptools"><span className="grow cut small named"><Icon name="terminal" size={16} />{folder?.split('/').at(-1) || 'Terminal'}</span>{!over && <IconButton icon="reload" label="New terminal" onClick={async () => { await del(`code/${id}/terminal`).catch(() => {}); again(); }} />}</div><div className={`tty ${over ? 'over' : ''}`}><div ref={box} />{over && <Calm icon="terminal" role="status" title={over}><Btn type="button" size="small" onClick={again}>Open again</Btn></Calm>}</div></>;
}

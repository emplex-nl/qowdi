import { AudioLines, BookOpen, Box, ChartNoAxesColumn, FileText, Image, KeyRound, Layers, Library, MessageSquare, Mic, ScrollText } from 'lucide-react';
import { store, useStore } from './lib.js';
import { Icon, IconButton, Nothing, Page, Slide } from './ui.jsx';
import './platform/platform.css';
import { Batches, Files, Keys, Logs, Models, Stores, Usage } from './platform/Data.jsx';
import { Docs } from './platform/Docs.jsx';
import { Chat, Images, Speech, Transcription } from './platform/Play.jsx';

// The API has a place of its own, next to the app.
const PAGES = [
  ['Playground', [['playground', 'Chat', MessageSquare, Chat, 'bare'], ['images', 'Images', Image, Images, 'bare'], ['speech', 'Speech', AudioLines, Speech, 'bare'], ['transcription', 'Transcription', Mic, Transcription, 'bare']]],
  ['Manage', [['usage', 'Usage', ChartNoAxesColumn, Usage], ['logs', 'Logs', ScrollText, Logs], ['keys', 'API keys', KeyRound, Keys], ['models', 'Models', Box, Models]]],
  ['Storage', [['files', 'Files', FileText, Files], ['stores', 'Vector stores', Library, Stores], ['batches', 'Batches', Layers, Batches]]],
];
const DOCS = ['docs', 'Docs', BookOpen, Docs];
const all = [...PAGES.flatMap(([, l]) => l), DOCS];

function Side({ at, drawer }) {
  const row = ([id, name, I]) => <a key={id} className="nav" href={`/platform/${id}`} aria-current={id === at ? 'page' : undefined}><I size={18} aria-hidden="true" /><span className="grow">{name}</span></a>;
  return <div className="side-in"><div className="plat-back"><a className="nav" href="/"><Icon name="back" /><span className="grow">Qowdi</span></a>{!drawer && <IconButton icon="fold" label="Hide sidebar" onClick={() => store.set({ folded: true })} />}</div>
    <nav className="scroll plat-nav" aria-label="API">{PAGES.map(([title, l]) => <div key={title}><p className="label">{title}</p>{l.map(row)}</div>)}<div className="plat-docs">{row(DOCS)}</div></nav></div>;
}
// Folded: the same pages as icons
const Rail = ({ at }) => <div className="side-in rail"><button type="button" className="nav" title="Show sidebar" aria-label="Show sidebar" onClick={() => store.set({ folded: false })}><Icon name="unfold" /></button><a className="nav" href="/" title="Back to Qowdi" aria-label="Back to Qowdi"><Icon name="back" /></a>
  <nav className="scroll" aria-label="API">{all.map(([id, name, I]) => <a key={id} className="nav" href={`/platform/${id}`} title={name} aria-label={name} aria-current={id === at ? 'page' : undefined}><I size={18} aria-hidden="true" /></a>)}</nav></div>;
export function Platform({ tab = 'playground' }) {
  const folded = useStore((s) => s.folded); const hit = all.find(([id]) => id === tab); const Body = hit?.[3];
  return <div className={`app platform ${folded ? 'folded' : ''}`}><aside className="side">{folded ? <Rail at={tab} /> : <Side at={tab} />}</aside>
    <div className="view">{!hit ? <Page title="API"><Nothing>Page not found</Nothing></Page> : hit[4] ? <Body key={tab} title={hit[1]} /> : <Page title={hit[1]} wide><Body key={tab} /></Page>}</div>
    <Slide title="API"><Side at={tab} drawer /></Slide></div>;
}

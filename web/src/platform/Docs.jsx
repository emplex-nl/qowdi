import { CopyButton, Highlighter, Segmented } from '@lobehub/ui';
import { useState } from 'react';
import { snippet } from './code.js';

const M = { model: 'qowdi' }; const hi = [{ role: 'user', content: 'Hello!' }];
// [method, path, what it does, an example to send]
const GROUPS = [
  ['Text', [['POST', '/responses', 'Answers with web search, file search, pictures, MCP and your own functions', { ...M, input: 'Hello!' }], ['GET', '/responses/{id}', 'Read, cancel or delete a stored response'], ['POST', '/conversations', 'Keep a conversation between responses', {}], ['POST', '/chat/completions', 'Chat with streaming, tools, JSON and image input', { ...M, messages: hi }], ['POST', '/completions', 'Continue a text', { ...M, prompt: 'Once upon a time', max_tokens: 50 }]]],
  ['Images', [['POST', '/images/generations', 'Create', { ...M, prompt: 'A lighthouse in a storm', size: '1536x1024' }], ['POST', '/images/edits', 'Change, with up to four pictures and a mask', { ...M, prompt: 'Make it night' }], ['POST', '/images/variations', 'Make another one like it']]],
  ['Audio', [['POST', '/audio/speech', 'Text to speech: mp3, opus, aac, flac, wav, pcm', { ...M, voice: 'alloy', input: 'Good morning!' }], ['POST', '/audio/transcriptions', 'Speech to text and subtitles', M], ['POST', '/audio/translations', 'Speech in any language to English text', M]]],
  ['Search', [['POST', '/embeddings', 'Meaning as numbers', { ...M, input: 'A cat on the sofa' }], ['POST', '/vector_stores', 'Search your files by meaning', { name: 'My files' }], ['POST', '/vector_stores/{id}/search', 'Search one store', { query: 'When do I water the tomatoes?' }]]],
  ['Files and jobs', [['POST', '/files', 'Store up to 100 MB per file'], ['POST', '/uploads', 'Send a large file in parts', { filename: 'notes.txt', bytes: 1000, mime_type: 'text/plain', purpose: 'assistants' }], ['POST', '/batches', 'Run a file full of requests', { input_file_id: 'file-…', endpoint: '/v1/responses', completion_window: '24h' }]]],
  ['More', [['POST', '/moderations', 'The chat model judges a text', { ...M, input: 'What a lovely day' }], ['GET', '/models', 'List models']]],
];
const FORMS = { '/images/variations': '  -F image=@photo.png', '/files': '  -F purpose=assistants \\\n  -F file=@notes.txt', '/images/edits': 1, '/audio/transcriptions': 1, '/audio/translations': 1 };
const AWAY = ['Realtime', 'Fine-tuning', 'Video', 'Code interpreter and containers', 'Computer use', 'Evals', 'Assistants (use Responses)', 'Admin API', 'WebP output', 'Token numbers as input', 'Times per word'];
const LANGS = [['python', 'Python'], ['javascript', 'JavaScript'], ['bash', 'cURL']];
const example = (base, method, path, body) => FORMS[path] === 1 || (body && path === '/audio/speech') ? snippet('bash', path.slice(1), body, base) : `curl ${base}${path} \\\n  -H "Authorization: Bearer $QOWDI_KEY"${FORMS[path] ? ` \\\n${FORMS[path]}` : body ? ` \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(body, null, 2)}'` : ''}`;
export function Docs() {
  const base = `${location.origin}/v1`; const [lang, setLang] = useState('python');
  return <><section><h2>Quickstart</h2><p className="muted">Works with any OpenAI SDK. Change the base URL and use <a href="/platform/keys">your key</a>.</p><div className="list"><div className="setrow"><span className="muted small">Base URL</span><code className="grow cut">{base}</code><CopyButton content={base} /></div></div>
    <Segmented aria-label="Language" value={lang} onChange={setLang} options={LANGS.map(([value, label]) => ({ value, label }))} style={{ justifySelf: 'start' }} /><Highlighter key={lang} language={lang} variant="filled" copyable>{snippet(lang, 'responses', { ...M, input: 'Hello!' }, base)}</Highlighter></section>
    {GROUPS.map(([title, l]) => <section key={title}><h2>{title}</h2><div className="list ends-list">{l.map(([m, p, t, body]) => <details key={p}><summary className="row"><span className="verb">{m}</span><span className="tx"><span className="t mono cut">/v1{p}</span><span className="d cut">{t}</span></span></summary><Highlighter language="bash" variant="borderless" copyable>{example(base, m, p, body)}</Highlighter></details>)}</div></section>)}
    <section><h2>Not available</h2><p className="muted">{AWAY.join(', ')}. These answer with a clear error.</p></section></>;
}

// The request on screen as code you can take with you.
const py = (v, pad = '') => v === null ? 'None' : v === true ? 'True' : v === false ? 'False' : Array.isArray(v) ? v.length ? `[\n${v.map((x) => `${pad}    ${py(x, `${pad}    `)},\n`).join('')}${pad}]` : '[]' : typeof v === 'object' ? `{\n${Object.entries(v).map(([k, x]) => `${pad}    ${JSON.stringify(k)}: ${py(x, `${pad}    `)},\n`).join('')}${pad}}` : JSON.stringify(v);
const js = (v, pad = '') => JSON.stringify(v, null, 2).replace(/^(\s*)"([A-Za-z_]\w*)":/gm, '$1$2:').replaceAll('\n', `\n${pad}`);
// path: what it is called in Python and in JavaScript, what comes back, and the file it takes
const CALLS = {
  'responses': ['responses.create', 'responses.create', (l) => l === 'python' ? 'print(result.output_text)' : 'console.log(result.output_text);'],
  'chat/completions': ['chat.completions.create', 'chat.completions.create', (l) => l === 'python' ? 'print(result.choices[0].message.content)' : 'console.log(result.choices[0].message.content);'],
  'images/generations': ['images.generate', 'images.generate', picture], 'images/edits': ['images.edit', 'images.edit', picture, ['image', 'photo.png']],
  'audio/speech': ['audio.speech.create', 'audio.speech.create', (l, b) => { const f = `speech.${b.response_format || 'mp3'}`; return l === 'python' ? `result.write_to_file("${f}")` : `fs.writeFileSync('${f}', Buffer.from(await result.arrayBuffer()));`; }],
  'audio/transcriptions': ['audio.transcriptions.create', 'audio.transcriptions.create', heard, ['file', 'hello.mp3']], 'audio/translations': ['audio.translations.create', 'audio.translations.create', heard, ['file', 'hello.mp3']],
  'embeddings': ['embeddings.create', 'embeddings.create', (l) => l === 'python' ? 'print(len(result.data[0].embedding))' : 'console.log(result.data[0].embedding.length);'],
  'moderations': ['moderations.create', 'moderations.create', (l) => l === 'python' ? 'print(result.results[0].flagged)' : 'console.log(result.results[0].flagged);'],
};
function picture(l, b) { const f = `picture.${b.output_format === 'jpeg' ? 'jpg' : 'png'}`; return l === 'python' ? `with open("${f}", "wb") as f:\n    f.write(base64.b64decode(result.data[0].b64_json))` : `fs.writeFileSync('${f}', Buffer.from(result.data[0].b64_json, 'base64'));`; }
function heard(l, b) { const words = /^(json|verbose_json)$/.test(b.response_format || 'json') ? 'result.text' : 'result'; return l === 'python' ? `print(${words})` : `console.log(${words});`; }
export const has = (path) => !!CALLS[path];
export function snippet(lang, path, body, base = `${location.origin}/v1`) {
  const [p, j, after, file] = CALLS[path]; const end = after(lang, body);
  if (lang === 'python') return `${/base64/.test(end) ? 'import base64\n' : ''}import os\nfrom openai import OpenAI\n\nclient = OpenAI(\n    base_url="${base}",\n    api_key=os.environ["QOWDI_KEY"],\n)\n\nresult = client.${p}(\n${Object.entries(body).map(([k, v]) => `    ${k}=${py(v, '    ')},\n`).join('')}${file ? `    ${file[0]}=open("${file[1]}", "rb"),\n` : ''})\n${end}`;
  if (lang === 'javascript') return `${/\bfs\./.test(end) || file ? "import fs from 'node:fs';\n" : ''}import OpenAI from 'openai';\n\nconst client = new OpenAI({\n  baseURL: '${base}',\n  apiKey: process.env.QOWDI_KEY,\n});\n\nconst result = await client.${j}({\n${Object.entries(body).map(([k, v]) => `  ${k}: ${js(v, '  ')},\n`).join('')}${file ? `  ${file[0]}: fs.createReadStream('${file[1]}'),\n` : ''}});\n${end}`;
  const head = `curl ${base}/${path} \\\n  -H "Authorization: Bearer $QOWDI_KEY" \\\n`; const out = path === 'audio/speech' ? ` \\\n  --output speech.${body.response_format || 'mp3'}` : '';
  if (file) return `${head}  -F ${file[0]}=@${file[1]}${Object.entries(body).map(([k, v]) => ` \\\n  -F ${k}='${String(v).replaceAll("'", "'\\''")}'`).join('')}`;
  return `${head}  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(body, null, 2).replaceAll("'", "'\\''")}'${out}`;
}

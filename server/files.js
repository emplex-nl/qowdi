import { writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { dir } from './config.js';
import { get, id, insert, now } from './db.js';

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.json': 'application/json', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.odt': 'application/vnd.oasis.opendocument.text' };
export const mimeOf = (name) => MIME[extname(name).toLowerCase()] || 'application/octet-stream';
const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };
export const sniff = (b) => b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : b.subarray(0, 4).toString() === 'GIF8' ? 'image/gif' : '';
export async function saveFile(userId, { name, bytes, source, prompt = '' }) {
  const key = id(); const image = sniff(bytes); const mime = image || mimeOf(name).replace(/^image\/.*/, 'application/octet-stream');
  const path = join(dir('files'), key + (EXT[image] || ''));
  await writeFile(path, bytes, { mode: 0o600 });
  const row = { id: key, user_id: userId, name: basename(String(name)).slice(0, 160) || 'file', mime, path, size: bytes.length, source, prompt: prompt.slice(0, 2000), created: now() };
  insert('files', row);
  return { id: key, name: row.name, mime, size: row.size };
}
export const fileOf = (userId, fileId) => get('SELECT * FROM files WHERE id=? AND user_id=?', String(fileId), userId);

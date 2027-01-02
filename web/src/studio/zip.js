// Several pictures in one download. Pictures are already packed tight, so they only need to be put together.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const check = (b) => { let c = ~0; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
export function zip(files) {
  const parts = []; const index = []; let at = 0; const names = new Set();
  for (const f of files) {
    let name = f.name.replace(/[/\\:]/g, ' '); for (let i = 2; names.has(name); i++) name = f.name.replace(/(\.\w+)?$/, ` ${i}$1`); names.add(name); const n = new TextEncoder().encode(name); const head = new DataView(new ArrayBuffer(26)); [20, 0x0800, 0, 0, 0x21].forEach((v, i) => head.setUint16(i * 2, v, true)); head.setUint32(10, check(f.bytes), true); head.setUint32(14, f.bytes.length, true); head.setUint32(18, f.bytes.length, true); head.setUint16(22, n.length, true);
    parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), head.buffer, n, f.bytes); const tail = new DataView(new ArrayBuffer(14)); tail.setUint32(10, at, true); index.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), head.buffer, tail.buffer, n); at += 30 + n.length + f.bytes.length;
  }
  const size = index.reduce((s, p) => s + (p.byteLength ?? p.length), 0); const end = new DataView(new ArrayBuffer(18)); end.setUint16(4, files.length, true); end.setUint16(6, files.length, true); end.setUint32(8, size, true); end.setUint32(12, at, true); return new Blob([...parts, ...index, Uint8Array.of(0x50, 0x4b, 5, 6), end.buffer], { type: 'application/zip' });
}

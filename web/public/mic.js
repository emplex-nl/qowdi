registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process([input]) { const c = input[0]; if (c) for (const s of c) { this.buf[this.n++] = s; if (this.n === 2048) { this.port.postMessage(this.buf.slice()); this.n = 0; } } return true; }
});

// マイクの音を 16bit PCM にして、約100ms ごとに渡す
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = [];
    this.size = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      this.buf.push(new Float32Array(ch));
      this.size += ch.length;
      if (this.size >= sampleRate / 10) {
        const out = new Int16Array(this.size);
        let o = 0;
        for (const b of this.buf) {
          for (let i = 0; i < b.length; i++) {
            const s = Math.max(-1, Math.min(1, b[i]));
            out[o++] = s < 0 ? s * 0x8000 : s * 0x7fff;
          }
        }
        this.port.postMessage(out.buffer, [out.buffer]);
        this.buf = [];
        this.size = 0;
      }
    }
    return true;
  }
}
registerProcessor("pcm-capture", PcmCapture);

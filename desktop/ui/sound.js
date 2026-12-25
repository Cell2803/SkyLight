// Bound the stereo queue to 120 ms. Never allocate in the audio render loop.
class SkySound extends AudioWorkletProcessor {
  constructor() {
    super();
    const size = 5760 * 2;
    this.buffer = new Int16Array(size);
    this.at = 0;
    this.fill = 0;
    this.ready = false;
    this.port.onmessage = ({ data }) => {
      const samples = new Int16Array(data);
      if (samples.length > size || samples.length % 2) return;
      const skip = Math.max(0, this.fill + samples.length - size);
      this.at = (this.at + skip) % size;
      this.fill -= skip;
      let end = (this.at + this.fill) % size;
      for (let i = 0; i < samples.length; i++) {
        this.buffer[end] = samples[i];
        end = (end + 1) % size;
      }
      this.fill += samples.length;
      if (this.fill >= 3840) this.ready = true;
    };
  }
  process(inputs, outputs) {
    if (!this.ready) return true;
    const left = outputs[0][0], right = outputs[0][1];
    for (let i = 0; i < left.length; i++) {
      if (!this.fill) { this.ready = false; break; }
      left[i] = this.buffer[this.at] / 32768;
      right[i] = this.buffer[this.at + 1] / 32768;
      this.at = (this.at + 2) % this.buffer.length;
      this.fill -= 2;
    }
    return true;
  }
}
registerProcessor('sky-sound', SkySound);

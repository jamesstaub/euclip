/**
 * The recorder's AudioWorklet processor, as source text. It is loaded from a blob URL, as cracked-up
 * loads its own processors: one load path in development and in the production build, with no separate
 * file for a bundler to place (and nothing to 404 on a host that serves the app from a sub-path).
 *
 * It copies its input out and does not touch it: its output is never written (silence), so the tap is a
 * side branch. A take runs while the "record" gate parameter is high. The gate is an audio-rate
 * parameter, scheduled on an exact sample by the main thread, so a start is sample-accurate and does not
 * depend on when a message happens to arrive. Each take posts chunks of both channels (the buffers are
 * transferred, not copied) and a last message when the gate falls or the take reaches `maxFrames`.
 */
export const TAP_NAME = 'euclip-tap';

export const TAP_SOURCE = `
class EuclipTap extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'record', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'a-rate' }];
  }

  constructor(options) {
    super();
    const given = (options && options.processorOptions) || {};
    this.chunkFrames = given.chunkFrames || 16384;
    this.maxFrames = given.maxFrames || Infinity;
    this.recording = false;
    this.spent = false;
    this.taken = 0;
    this.startFrame = 0;
    this.left = null;
    this.right = null;
    this.filled = 0;
  }

  flush(last, capped) {
    const left = this.left;
    const right = this.right;
    const message = { left: left ? left.buffer : null, right: right ? right.buffer : null, frames: this.filled, startFrame: this.startFrame, last: last, capped: capped };
    this.left = null;
    this.right = null;
    this.filled = 0;
    this.port.postMessage(message, left ? [left.buffer, right.buffer] : []);
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0] || [];
    const first = input[0];
    const second = input[1] || first;
    const gate = parameters.record;
    const frames = first ? first.length : 128;
    for (let i = 0; i < frames; i++) {
      const high = (gate.length > 1 ? gate[i] : gate[0]) >= 0.5;
      if (!high) {
        this.spent = false;
        if (this.recording) {
          this.recording = false;
          this.flush(true, false);
        }
        continue;
      }
      if (this.spent) continue;
      if (!this.recording) {
        this.recording = true;
        this.taken = 0;
        this.startFrame = currentFrame + i;
      }
      if (!this.left) {
        this.left = new Float32Array(this.chunkFrames);
        this.right = new Float32Array(this.chunkFrames);
      }
      this.left[this.filled] = first ? first[i] : 0;
      this.right[this.filled] = second ? second[i] : 0;
      this.filled++;
      this.taken++;
      if (this.taken >= this.maxFrames) {
        this.recording = false;
        this.spent = true;
        this.flush(true, true);
      } else if (this.filled === this.chunkFrames) {
        this.flush(false, false);
      }
    }
    return true;
  }
}
registerProcessor('${TAP_NAME}', EuclipTap);
`;

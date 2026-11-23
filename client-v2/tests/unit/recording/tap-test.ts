import { module, test } from 'qunit';
import { CaptureTap } from 'client-v2/audio/recording/tap';
import { toPcm16 } from 'client-v2/audio/recording/wav';

const RATE = 44100;

/** A stereo signal that is different in each channel and never repeats within the test. */
function signal(
  frames: number,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const left = new Float32Array(new ArrayBuffer(frames * 4));
  const right = new Float32Array(new ArrayBuffer(frames * 4));
  for (let i = 0; i < frames; i++) {
    left[i] = 0.8 * Math.sin((2 * Math.PI * 441 * i) / RATE + i * 1e-6 * i);
    right[i] = ((i * 7) % 2000) / 2000 - 0.5;
  }
  return [left, right];
}

interface Run {
  start: number;
  left: Float32Array;
  right: Float32Array;
  capped: boolean;
  rendered: AudioBuffer;
  source: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
}

/** Renders a known signal through a tap that is armed at `from` (and stopped at `to`, if given). */
async function run(options: {
  seconds: number;
  from: number;
  to?: number;
  maxSeconds?: number;
}): Promise<Run> {
  const frames = Math.round(options.seconds * RATE);
  const context = new OfflineAudioContext(2, frames, RATE);
  const source = signal(frames);
  const buffer = context.createBuffer(2, frames, RATE);
  buffer.copyToChannel(source[0], 0);
  buffer.copyToChannel(source[1], 1);
  const player = new AudioBufferSourceNode(context, { buffer });
  player.connect(context.destination);
  const tap = await CaptureTap.create(context, player, {
    chunkFrames: 4096,
    ...(options.maxSeconds === undefined
      ? {}
      : { maxSeconds: options.maxSeconds }),
  });
  const lefts: Float32Array[] = [];
  const rights: Float32Array[] = [];
  let start = -1;
  const ended = new Promise<boolean>((resolve) => {
    tap.onChunk = (l, r, startFrame) => {
      start = startFrame;
      lefts.push(l.slice());
      rights.push(r.slice());
    };
    tap.onEnd = resolve;
  });
  tap.startAt(options.from);
  if (options.to !== undefined) tap.stopAt(options.to);
  player.start();
  const rendered = await context.startRendering();
  const capped = await ended;
  const join = (parts: Float32Array[]): Float32Array => {
    const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const part of parts) {
      all.set(part, at);
      at += part.length;
    }
    return all;
  };
  return {
    start,
    left: join(lefts),
    right: join(rights),
    capped,
    rendered,
    source,
  };
}

module('Unit | Recording | tap', function () {
  test('a known signal comes back sample for sample, within 16-bit rounding, from the exact start', async function (assert) {
    // (0.1 + 0.2 is a hair past 0.3: the start is still the sample 0.3 means)
    const result = await run({ seconds: 1, from: 0.1 + 0.2, to: 0.7 });
    const first = Math.round(0.3 * RATE);
    assert.strictEqual(result.start, first, 'starts on the sample asked for');
    assert.strictEqual(result.left.length, Math.round(0.4 * RATE), 'length');
    assert.false(result.capped);

    // through the encoder and back, as a saved take is
    const pcm = toPcm16(result.left, result.right);
    let worst = 0;
    for (let i = 0; i < result.left.length; i++) {
      worst = Math.max(
        worst,
        Math.abs(pcm[2 * i]! / 32768 - result.source[0][first + i]!),
        Math.abs(pcm[2 * i + 1]! / 32768 - result.source[1][first + i]!),
      );
    }
    assert.true(worst <= 0.5 / 32768 + 1e-7, `worst error ${worst}`);
    assert.true(
      result.left.every((value, i) => value === result.source[0][first + i]),
      'before 16-bit rounding it is exact',
    );
  });

  test('the tap is a side branch: what the context hears is the same with it as without it', async function (assert) {
    const result = await run({ seconds: 0.5, from: 0, to: 0.25 });
    // the same signal with no tap anywhere (the context's own output is the reference: it is not
    // quite the buffer, which a browser's destination scales by a hair)
    const context = new OfflineAudioContext(2, result.source[0].length, RATE);
    const buffer = context.createBuffer(2, result.source[0].length, RATE);
    buffer.copyToChannel(result.source[0], 0);
    buffer.copyToChannel(result.source[1], 1);
    const player = new AudioBufferSourceNode(context, { buffer });
    player.connect(context.destination);
    player.start();
    const control = await context.startRendering();
    for (const channel of [0, 1]) {
      const heard = result.rendered.getChannelData(channel);
      const alone = control.getChannelData(channel);
      assert.true(
        heard.every((value, i) => value === alone[i]),
        `channel ${channel} is identical`,
      );
    }
  });

  test('a take stops at the cap, as if stopped by hand', async function (assert) {
    const result = await run({ seconds: 1, from: 0.1, maxSeconds: 0.25 });
    assert.true(result.capped, 'said to have been capped');
    assert.strictEqual(result.left.length, Math.round(0.25 * RATE));
    assert.strictEqual(result.start, Math.round(0.1 * RATE));
  });
});

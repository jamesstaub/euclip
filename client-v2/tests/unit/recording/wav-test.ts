import { module, test } from 'qunit';
import {
  clock,
  encodeWav,
  stamp,
  toPcm16,
  wavHeader,
  WAV_HEADER_BYTES,
} from 'client-v2/audio/recording/wav';

module('Unit | Recording | WAV encoder', function () {
  test('the header says what the file is', async function (assert) {
    const blob = encodeWav(
      new Float32Array([0, 0.5, -0.5]),
      new Float32Array([1, -1, 0]),
      48000,
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const text = (at: number): string =>
      String.fromCharCode(...bytes.slice(at, at + 4));
    assert.strictEqual(blob.type, 'audio/wav');
    assert.strictEqual(bytes.length, WAV_HEADER_BYTES + 3 * 2 * 2, 'length');
    assert.strictEqual(text(0), 'RIFF');
    assert.strictEqual(view.getUint32(4, true), bytes.length - 8, 'riff size');
    assert.strictEqual(text(8), 'WAVE');
    assert.strictEqual(text(12), 'fmt ');
    assert.strictEqual(view.getUint32(16, true), 16);
    assert.strictEqual(view.getUint16(20, true), 1, 'PCM');
    assert.strictEqual(view.getUint16(22, true), 2, 'stereo');
    assert.strictEqual(view.getUint32(24, true), 48000, 'sample rate');
    assert.strictEqual(view.getUint32(28, true), 48000 * 4, 'byte rate');
    assert.strictEqual(view.getUint16(32, true), 4, 'block align');
    assert.strictEqual(view.getUint16(34, true), 16, 'bits');
    assert.strictEqual(text(36), 'data');
    assert.strictEqual(view.getUint32(40, true), 12, 'data size');
  });

  test('channels are interleaved, left first', function (assert) {
    const pcm = toPcm16(
      new Float32Array([0.5, 0.25]),
      new Float32Array([-0.5, -0.25]),
    );
    assert.deepEqual([...pcm], [16384, -16384, 8192, -8192]);
  });

  test('samples are rounded, and clipped to the 16-bit range rather than wrapped', function (assert) {
    const pcm = toPcm16(
      new Float32Array([2, -2, 1, -1, NaN, 0.00001]),
      new Float32Array([32767.5 / 32768, 1e9, -1e9, 0, 0, -0.00001]),
    );
    assert.deepEqual(
      [...pcm],
      [32767, 32767, -32768, 32767, 32767, -32768, -32768, 0, 0, 0, 0, 0],
    );
  });

  test('an empty take is a header only; wavHeader alone agrees', function (assert) {
    const header = wavHeader(0, 44100);
    assert.strictEqual(header.length, 44);
    assert.strictEqual(new DataView(header.buffer).getUint32(40, true), 0);
  });

  test('a take is named by the local date and time, and its time is m:ss', function (assert) {
    assert.strictEqual(stamp(new Date(2026, 10, 3, 4, 7)), '2026-11-03 04.07');
    assert.strictEqual(clock(0), '0:00');
    assert.strictEqual(clock(65.9), '1:05');
    assert.strictEqual(clock(600), '10:00');
  });
});

import { module, test } from 'qunit';
import {
  autoWahTrack,
  dirtTrack,
  echoRoomTrack,
  filterSweepTrack,
  wobbleBassTrack,
} from 'client-v2/project/effect-presets';
import { defaultProject, withPattern } from 'client-v2/project/default-project';
import {
  controlKey,
  type StoredValue,
  type TrackDocument,
} from 'client-v2/project/schema';
import { peak, rms, startProject } from 'client-v2/tests/helpers/runner';

/** The track with the person's own values on some controls: what moving them would have stored. */
function withValues(
  track: TrackDocument,
  values: Record<string, StoredValue>,
): TrackDocument {
  const controls = { ...track.values.controls };
  for (const [key, value] of Object.entries(values)) {
    controls[key] = { ...controls[key], value };
  }
  return { ...track, values: { ...track.values, controls } };
}

/** The track as the default project plays it (its own script and nothing else), rendered. */
async function render(
  track: TrackDocument,
  seconds = 4,
  bpm = 120,
): Promise<AudioBuffer> {
  const h = await startProject(
    { ...defaultProject(), bpm, tracks: [track] },
    seconds,
  );
  const error = h.runner.error(track.id);
  if (error) throw new Error(error.message);
  return h.render();
}

/** How much of a stretch is high frequency: the signal's first difference against the signal. */
function brightness(buffer: AudioBuffer, from: number, to: number): number {
  const data = buffer.getChannelData(0);
  const end = Math.min(data.length, Math.round(to * buffer.sampleRate));
  let level = 0;
  let change = 0;
  for (let i = Math.round(from * buffer.sampleRate) + 1; i < end; i++) {
    level += data[i]! * data[i]!;
    change += (data[i]! - data[i - 1]!) ** 2;
  }
  return level > 0 ? Math.sqrt(change / level) : 0;
}

/** The energy of the highs in a stretch: the second difference of the signal (absolute, not against the level). */
function highs(buffer: AudioBuffer, from: number, to: number): number {
  const data = buffer.getChannelData(0);
  const end = Math.min(data.length, Math.round(to * buffer.sampleRate));
  let sum = 0;
  for (let i = Math.round(from * buffer.sampleRate) + 2; i < end; i++) {
    sum += (data[i]! - 2 * data[i - 1]! + data[i - 2]!) ** 2;
  }
  return Math.sqrt(sum);
}

/** The brightness in each window of a stretch, with the level there. */
function windows(
  buffer: AudioBuffer,
  seconds: number,
  window = 0.1,
): { level: number; bright: number }[] {
  const out: { level: number; bright: number }[] = [];
  for (let from = 0; from + window <= seconds; from += window) {
    out.push({
      level: rms(buffer, from, from + window),
      bright: brightness(buffer, from, from + window),
    });
  }
  return out;
}

/** The root mean square of the difference between two renders. */
function difference(a: AudioBuffer, b: AudioBuffer): number {
  let sum = 0;
  let count = 0;
  for (let c = 0; c < 2; c++) {
    const x = a.getChannelData(c);
    const y = b.getChannelData(c);
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      sum += (x[i]! - y[i]!) ** 2;
      count++;
    }
  }
  return Math.sqrt(sum / count);
}

const spread = (values: number[]): number =>
  Math.max(...values) - Math.min(...values);

module('Unit | Track presets | Effects and LFO', function () {
  test('Filter sweep: the LFO moves the cutoff (depth 0 is a still filter), and its rate follows the tempo', async function (assert) {
    const track = filterSweepTrack('');
    const depth = controlKey('#sweep', 'depth');
    const swept = await render(track);
    const still = await render(withValues(track, { [depth]: 0 }));
    assert.true(Math.min(rms(swept), rms(still)) > 0.005, 'both sound');
    const gap = difference(swept, still);
    assert.true(gap > 0.3 * rms(still), `the sweep changes the sound (${gap})`);
    const level = (buffer: AudioBuffer): number[] =>
      windows(buffer, 3.8, 0.25).map((w) => w.level);
    assert.true(
      spread(level(swept)) > 1.5 * spread(level(still)),
      'the level moves with the cutoff, which the still filter does not',
    );

    // the rate is a note length: half a note is one cycle a second at 120 and one every two seconds at 60
    for (const [bpm, hz] of [
      [120, 1],
      [60, 0.5],
    ] as const) {
      const h = await startProject(
        { ...defaultProject(), bpm, tracks: [track] },
        1,
      );
      const lfo = [...h.engine.scope(track.id).select('#sweep')][0]!;
      assert.strictEqual(lfo.param('frequency').synced, '1/2');
      assert.true(
        Math.abs(Number(lfo.param('frequency').value) - hz) < 1e-6,
        `${bpm} bpm: ${hz} Hz`,
      );
    }
  });

  test('Dirt: it differs from the clean track (no overdrive, no crusher), adds highs, and the drive lane is in play', async function (assert) {
    const track = dirtTrack('');
    // the same track with the two effects taken out of its chain: what the effects add
    const bare: TrackDocument = {
      ...track,
      script: track.script
        .replace(/ {2}\.overdrive.*\n/, '')
        .replace(/ {2}\.bitcrusher.*\n/, ''),
    };
    assert.notStrictEqual(bare.script, track.script);
    const without = (t: TrackDocument): TrackDocument => {
      const controls = { ...t.values.controls };
      const key = controlKey('#dirt', 'drive');
      controls[key] = { ...controls[key], options: {} };
      return { ...t, values: { ...t.values, controls } };
    };
    const dirty = await render(track);
    const plain = await render(bare);
    assert.true(Math.min(rms(dirty), rms(plain)) > 0.005, 'both sound');
    assert.true(
      difference(dirty, plain) > 0.3 * rms(plain),
      'overdrive and crusher change the sound',
    );
    // overdrive squashes the peaks of the hit against its body: the crest (peak over rms) is lower
    const crest = (buffer: AudioBuffer): number =>
      peak(buffer, 0, 4) / rms(buffer, 0, 4);
    assert.true(crest(dirty) < 0.85 * crest(plain), 'the peaks are squashed');
    // the lane: with its steps taken away the single value plays on every hit
    const flat = await render(without(track));
    const lane = difference(dirty, flat);
    assert.true(lane > 0.1 * rms(dirty), 'the drive lane is in play');
    // each control does something: the bits
    const crushed = await render(
      withValues(track, { [controlKey('#crush', 'bits')]: 2 }),
    );
    assert.true(difference(crushed, dirty) > 0.1 * rms(dirty), 'bits');
  });

  test('Echo and room: the delay makes a second hit one dotted eighth later, the reverb a tail; both are in the track', async function (assert) {
    // one clap, on step 4: 0.5 s at 120 bpm
    const track = withPattern(
      echoRoomTrack(''),
      'steps',
      [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    );
    const echo = controlKey('#echo', 'mix');
    const room = controlKey('#room', 'mix');
    const full = await render(track);
    const dry = await render(withValues(track, { [echo]: 0, [room]: 0 }));
    const noRoom = await render(withValues(track, { [room]: 0 }));
    const noEcho = await render(withValues(track, { [echo]: 0 }));
    const echoed = (buffer: AudioBuffer): number =>
      rms(buffer, 0.5 + 0.375, 0.5 + 0.375 + 0.06);
    assert.true(echoed(dry) < 1e-4, 'dry: nothing there');
    assert.true(echoed(noRoom) > 0.01, 'the delay: a second hit');
    assert.true(
      echoed(noRoom) > 3 * echoed(noEcho),
      'it is the delay, not the room',
    );
    // when the echoes have gone the reverb is still there
    const tail = (buffer: AudioBuffer): number => rms(buffer, 3, 3.9);
    assert.true(tail(dry) < 1e-4, 'the dry clap is over');
    assert.true(tail(noEcho) > 0.002, 'the reverb leaves a tail');
    assert.true(tail(full) > 0.002, 'with both');

    // the time follows the tempo: at 60 bpm the clap is at 1 s and the echo 0.75 s after it
    const slow = await render(withValues(track, { [room]: 0 }), 4, 60);
    const at = (seconds: number): number => rms(slow, seconds, seconds + 0.06);
    assert.true(
      at(1 + 0.75) > 0.01,
      'at 60 bpm the echo is 0.75 s after the hit',
    );
    assert.true(at(1 + 0.375) < at(1 + 0.75) / 5, 'and not at 120’s time');
  });

  test('Wobble bass: an LFO outside the macro moves its cutoff', async function (assert) {
    const track = wobbleBassTrack('');
    const depth = controlKey('#wobble', 'depth');
    const noPitch = controlKey('#synth', 'lfoDepth');
    const wobbling = await render(withValues(track, { [noPitch]: 0 }), 4);
    const still = await render(
      withValues(track, { [noPitch]: 0, [depth]: 0 }),
      4,
    );
    assert.true(Math.min(rms(wobbling), rms(still)) > 0.005, 'both sound');
    assert.true(
      difference(wobbling, still) > 0.2 * rms(still),
      'the external LFO changes the sound (it reaches the macro’s cutoff)',
    );
    // within one long note the brightness moves with the LFO; with no LFO it settles
    const move = (buffer: AudioBuffer): number =>
      spread(windows(buffer, 0.5, 0.05).map((w) => w.bright));
    assert.true(move(wobbling) > 1.5 * move(still), 'a note wobbles');
    // and the synth's own pitch LFO is a different thing: it changes the sound too
    const vibrato = await render(
      withValues(track, { [depth]: 0, [noPitch]: 40 }),
      4,
    );
    assert.true(
      difference(vibrato, still) > 0.1 * rms(still),
      'its own pitch LFO',
    );
  });

  test('Auto-wah: the filter opens more in the loud passages than the quiet ones, and not with depth 0', async function (assert) {
    const track = autoWahTrack('');
    const depth = controlKey('#depth', 'gain');
    const wah = await render(track);
    const flat = await render(withValues(track, { [depth]: 0 }));
    assert.true(Math.min(rms(wah), rms(flat)) > 0.005, 'both sound');
    assert.true(
      difference(wah, flat) > 0.2 * rms(flat),
      'the follower opens the filter',
    );
    // the loop's own loudness, window by window (its sound with the filter open and no follower)
    const open = await render(
      withValues(track, {
        [depth]: 0,
        [controlKey('#filter', 'frequency')]: 20000,
      }),
    );
    const size = 0.1;
    const count = 38;
    const order = Array.from({ length: count }, (_, at) => ({
      at,
      level: rms(open, at * size, (at + 1) * size),
    }))
      .filter((w) => w.level > 1e-3)
      .sort((a, b) => a.level - b.level);
    const third = Math.floor(order.length / 3);
    const quiet = order.slice(0, third).map((w) => w.at);
    const loud = order.slice(-third).map((w) => w.at);
    // how much more highs the wah has than the still filter, in a stretch of windows
    const opened = (windowsAt: number[]): number =>
      windowsAt.reduce(
        (sum, at) =>
          sum +
          highs(wah, at * size, (at + 1) * size) /
            highs(flat, at * size, (at + 1) * size),
        0,
      ) / windowsAt.length;
    assert.true(third >= 5, 'there are loud and quiet passages to compare');
    assert.true(
      opened(loud) > 1.5 * opened(quiet),
      'more highs where it is loud',
    );
    assert.true(opened(loud) > 2, 'and clearly brighter than the filter alone');
  });
});

import { module, test } from 'qunit';
import { euclid as euclidOf, invert, rotate } from 'cracked-up/util';
import {
  ALGORITHMIC_STEPS,
  algorithmicTrack,
  controlPanelTrack,
  grainCloudTrack,
  GRAIN_CLOUD_SCRIPT,
} from 'client-v2/project/ui-presets';
import { withPattern } from 'client-v2/project/default-project';
import { stepGridKey, type TrackDocument } from 'client-v2/project/schema';
import {
  difference,
  projectOf,
  renderTrack,
  withValues,
} from 'client-v2/tests/helpers/preset-render';
import type { ControlView } from 'client-v2/audio/runner/types';
import {
  peak,
  rms,
  startProject,
  type Harness,
} from 'client-v2/tests/helpers/runner';

const GRID = stepGridKey('steps');

module('Unit | Track presets | UI and code', function () {
  test('Control panel: every option on its line does what its comment says', async function (assert) {
    const track = controlPanelTrack('');
    const h = await startProject(projectOf(track), 1);
    const view = (key: string): ControlView =>
      h.runner.allControls(track.id).find((c) => c.key === key)!;
    const numbers = (control: ControlView) => {
      if (control.meta.kind !== 'number') throw new Error('not a number');
      return control.meta;
    };

    assert.strictEqual(
      h.runner
        .stepGrids(track.id)
        .map((g) => g.label)
        .join(),
      'pattern',
      'label on a grid',
    );
    assert.strictEqual(view('#crush › rate').label, 'crush rate', 'label');
    assert.strictEqual(view('#sampler › speed').mode, 'semitones', 'mode');
    const speed = view('#sampler › speed');
    assert.strictEqual(speed.lane?.sequence, 'steps', 'perStep: a lane');
    assert.strictEqual(speed.lane?.locked, 6, 'pre-filled: six steps hold one');
    assert.deepEqual(
      speed.lane?.held.map((v) => Math.round(12 * Math.log2(v))),
      [0, 3, 7, 0, 5, 12],
      'a rising figure, in semitones',
    );
    const q = view('#filter › q');
    assert.strictEqual(q.kind, 'knob', 'knob');
    assert.strictEqual(view('#filter › frequency').kind, 'slider', 'slider');
    assert.strictEqual(view('#sampler › reverse').kind, 'toggle', 'toggle');
    const range = numbers(q);
    assert.deepEqual([range.min, range.max], [0.5, 12], 'min, max');
    assert.deepEqual(numbers(view('#crush › bits')).values, [2, 4, 8, 16]);
    assert.strictEqual(numbers(view('#level › gain')).step, 0.1, 'step');
    assert.strictEqual(
      view('#filter › frequency').glide?.seconds,
      0.3,
      'glide',
    );
    assert.strictEqual(
      h.runner.waveforms(track.id)[0]?.label,
      'snare',
      'a label on the waveform editor',
    );
    // (the preset has no `select` line: only the sampler's fadeShape is a choice, and this one is not about fades)

    // the lane is heard: without its steps every hit is at speed 1
    const heard = await renderTrack(track, 4);
    const lane = Object.fromEntries(
      Object.entries(track.values.controls).map(([key, value]) => [
        key,
        key === '#sampler › speed' ? { ...value, options: {} } : value,
      ]),
    );
    const flat = await renderTrack({ ...track, values: { controls: lane } }, 4);
    assert.true(Math.min(rms(heard), rms(flat)) > 0.005, 'both sound');
    assert.true(difference(heard, flat) > 0.2 * rms(flat), 'the lane plays');
  });

  module('Algorithmic pattern', function () {
    const track = algorithmicTrack('');
    const doc = (h: Harness): number[] =>
      h.doc.tracks[0]!.values.controls[GRID]!.value as number[];
    const playing = (h: Harness): number[] => [
      ...h.runner.stepGrids(track.id)[0]!.steps,
    ];
    const move = (h: Harness, key: string, value: number | boolean): void =>
      h.apply({ type: 'setControlValue', scope: track.id, key, value });
    const euclid = (hits: number, turn = 0, flip = false): number[] => {
      const pattern = rotate(euclidOf(hits, 16), turn);
      return flip ? invert(pattern) : pattern;
    };

    test('it starts as its sliders say, and running the script never rewrites a pattern', async function (assert) {
      const h = await startProject(projectOf(track), 1);
      assert.deepEqual(playing(h), euclid(5), 'the sliders’ pattern on load');
      assert.deepEqual(doc(h), euclid(5));
      assert.deepEqual(h.derived, [], 'the script wrote nothing on load');
      // a pattern edited by hand stays through a run of the script
      const mine = [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
      h.apply({
        type: 'setControlValue',
        scope: track.id,
        key: GRID,
        value: mine,
      });
      await h.setScript(track.id, track.script);
      assert.deepEqual(playing(h), mine, 'a run keeps the hand edit');
      assert.deepEqual(doc(h), mine);
      assert.deepEqual(h.derived, [], 'still nothing written by the script');
    });

    test('moving a slider writes the pattern into the project (stored, not a step to undo); undoing the move writes it back', async function (assert) {
      const h = await startProject(projectOf(track), 1);
      move(h, 'hits', 7);
      assert.deepEqual(playing(h), euclid(7));
      assert.deepEqual(doc(h), euclid(7), 'the project holds it');
      assert.true(
        h.derived.some(
          (op) => op.type === 'setControlValue' && op.key === GRID,
        ),
        'by the script’s own `set`: the app records those as stored, not undoable',
      );
      move(h, 'turn', 3);
      assert.deepEqual(doc(h), euclid(7, 3));
      move(h, 'flip', true);
      assert.deepEqual(doc(h), euclid(7, 3, true));
      // undo puts a slider back (an operation with its old value): the pattern follows
      move(h, 'flip', false);
      move(h, 'turn', 0);
      move(h, 'hits', 5);
      assert.deepEqual(doc(h), euclid(5));
      assert.deepEqual(playing(h), euclid(5));
    });

    test('a recalled snapshot whose sliders differ rewrites the pattern to match, in the project and in the sound', async function (assert) {
      const h = await startProject(projectOf(track), 1);
      const want = euclid(9, 2);
      h.apply({
        type: 'recallSnapshot',
        id: 's1',
        ops: [
          { type: 'setControlValue', scope: track.id, key: 'hits', value: 9 },
          { type: 'setControlValue', scope: track.id, key: 'turn', value: 2 },
          { type: 'setControlValue', scope: track.id, key: GRID, value: want },
        ],
      });
      assert.deepEqual(doc(h), want, 'the project');
      assert.deepEqual(playing(h), want, 'the sound');
    });

    test('the callback is a second process: a chance of 0 skips every step, and a hit on the beat is louder than one off it', async function (assert) {
      const one = (index: number): TrackDocument =>
        withPattern(
          track,
          'steps',
          Array.from({ length: 16 }, (_, i) => (i === index ? 1 : 0)),
        );
      // (steps 4 and 6, not 0: the first step sounds quieter while the strip fades in, and an odd step
      // starts half a sample late, which takes the top off a hat)
      const onBeat = await renderTrack(one(4), 2);
      const offBeat = await renderTrack(one(6), 2);
      const loud = peak(onBeat, 0, 2);
      const soft = peak(offBeat, 0, 2);
      assert.true(loud > 0.01, 'it sounds');
      assert.true(
        Math.abs(loud / soft - 2) < 0.4,
        `on the beat about twice as loud (${loud} against ${soft})`,
      );
      const never = await renderTrack(withValues(track, { keep: 0 }), 2);
      assert.true(rms(never) < 1e-6, 'with chance 0 nothing plays');
      const always = await renderTrack(track, 2);
      assert.true(rms(always) > 0.002, 'with chance 1 it plays');
    });

    test('its stored pattern is what the default sliders make', function (assert) {
      assert.deepEqual(track.values.controls[GRID]!.value, [
        ...ALGORITHMIC_STEPS,
      ]);
      assert.strictEqual(
        ALGORITHMIC_STEPS.filter((n) => n).length,
        5,
        'five hits',
      );
    });
  });

  module('Grain cloud', function () {
    /** The largest step from one sample to the next, in a stretch of one channel. */
    const jump = (buffer: AudioBuffer, from: number, to: number): number => {
      const data = buffer.getChannelData(0);
      let most = 0;
      for (
        let i = Math.round(from * buffer.sampleRate) + 1;
        i < Math.min(data.length, Math.round(to * buffer.sampleRate));
        i++
      ) {
        most = Math.max(most, Math.abs(data[i]! - data[i - 1]!));
      }
      return most;
    };

    test('at its defaults it sounds, does not clip and has no clicks; the fades are what keep it clean', async function (assert) {
      const track = grainCloudTrack('');
      const h = await startProject(projectOf(track), 6);
      assert.strictEqual(h.runner.error(track.id), null);
      assert.deepEqual(h.runner.warnings(track.id), []);
      const buffer = await h.render();
      // (from the first second on: the strip fades in, and the first grains are sparse)
      const level = rms(buffer, 1, 6);
      const top = Math.max(peak(buffer, 0, 6, 0), peak(buffer, 0, 6, 1));
      const step = jump(buffer, 0, 6);
      assert.true(level > 0.05, `it sounds (rms ${level})`);
      assert.true(top < 0.8, `it does not clip (peak ${top})`);
      assert.true(
        step < 0.05,
        `no clicks: the largest step between samples is ${step}`,
      );

      // the same grains with no fades: the clicks a fade takes out (so the bound above can fail)
      const bare = await renderTrack(
        {
          ...track,
          script: GRAIN_CLOUD_SCRIPT.replace(
            "fadeShape: 'hann',",
            'fadeIn: 0, fadeOut: 0,',
          ),
        },
        6,
      );
      assert.true(
        jump(bare, 0, 6) > 2 * step,
        `without fades the step is ${jump(bare, 0, 6)}`,
      );
    });

    test('a render is repeatable (a seeded random), and the position is heard', async function (assert) {
      const track = grainCloudTrack('');
      const first = await renderTrack(track, 4);
      const again = await renderTrack(track, 4);
      assert.true(
        difference(first, again) < 0.001 * rms(first),
        'the same grains twice',
      );
      const moved = await renderTrack(withValues(track, { position: 0.1 }), 4);
      assert.true(difference(first, moved) > 0.2 * rms(first), 'the position');
    });

    test('the LFO is read through the poll: its readings stay within its depth, and move', async function (assert) {
      const track = grainCloudTrack('');
      const h = await startProject(projectOf(track), 6);
      const seen: number[] = [];
      const where = [...h.engine.scope(track.id).select('#where')][0]!;
      where.on('value', (value: number) => seen.push(value));
      await h.render();
      // (an offline render makes its grains before any reading comes back, so they all start at the
      // position: the scan itself is only heard in a real-time context)
      assert.true(seen.length > 100, `${seen.length} readings`);
      assert.true(Math.max(...seen) <= 0.25 + 1e-6, 'within the depth');
      assert.true(Math.max(...seen) > 0.2, 'it goes up');
    });

    test('its controls, and a waveform that shows the sampler', async function (assert) {
      const track = grainCloudTrack('');
      const h = await startProject(projectOf(track), 1);
      const view = (key: string): ControlView =>
        h.runner.allControls(track.id).find((c) => c.key === key)!;
      assert.deepEqual(
        h.runner
          .allControls(track.id)
          .map((c) => c.label)
          .sort(),
        [
          'detune',
          'density',
          'grain length',
          'level',
          'pitch',
          'position',
          'scan range',
          'scan rate',
        ].sort(),
      );
      assert.strictEqual(
        view('grain').mode,
        'ms',
        'a grain length in milliseconds',
      );
      assert.strictEqual(view('#scan › frequency').kind, 'slider');
      assert.strictEqual(h.runner.waveforms(track.id).length, 1);
      assert.strictEqual(h.runner.stepGrids(track.id)[0]?.name, 'steps');
    });
  });
});

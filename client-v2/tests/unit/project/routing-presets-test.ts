import { module, test } from 'qunit';
import {
  KIT_CHAIN_PATTERNS,
  drumBusTrack,
  kitChainTrack,
} from 'client-v2/project/routing-presets';
import { withPattern } from 'client-v2/project/default-project';
import { busKey, controlKey } from 'client-v2/project/schema';
import {
  difference,
  muted,
  projectOf,
  renderDoc,
  renderTrack,
  withValues,
} from 'client-v2/tests/helpers/preset-render';
import { peak, rms, startProject } from 'client-v2/tests/helpers/runner';

const EMPTY16 = Array.from({ length: 16 }, () => 0);
/** one hit on step 4 (half a second at 120 bpm) */
const ONE_HIT = EMPTY16.map((_, i) => (i === 4 ? 1 : 0));

module('Unit | Track presets | Routing and Multi-sequencer', function () {
  test('Drum bus: the three drums are one bus, with a grid each; muting the track silences the reverb too', async function (assert) {
    const track = drumBusTrack('');
    const h = await startProject(projectOf(track), 1);
    const grids = h.runner.stepGrids(track.id).map((g) => g.name);
    assert.deepEqual(grids, ['kicks', 'snares', 'hats'], 'a grid per drum');
    const rows = h.runner.chainGraph(track.id)!.rows;
    const drums = rows.find((row) => row.bus === 'drums');
    assert.deepEqual(
      drums?.nodes.map((n) => n.type),
      ['compressor'],
      'the compressor is an insert of the bus',
    );
    assert.deepEqual(drums?.destination, { kind: 'bus', name: 'channel' });
    assert.strictEqual(
      rows.filter(
        (row) =>
          row.destination.kind === 'bus' && row.destination.name === 'drums',
      ).length,
      3,
      'three samplers feed it',
    );

    // a lone snare, so that what is left after the hit is the reverb
    const lone = withPattern(
      withPattern(withPattern(track, 'kicks', EMPTY16), 'hats', EMPTY16),
      'snares',
      ONE_HIT,
    );
    const doc = projectOf(lone);
    const heard = await renderDoc(doc, 4);
    assert.true(rms(heard, 0.5, 0.7) > 0.01, 'the snare');
    assert.true(
      rms(heard, 0.9, 1.5) > 0.0005,
      'the reverb is still there after the hit (the loop repeats it at 2.5 s)',
    );
    const dry = await renderDoc(
      projectOf(withValues(lone, { [controlKey('#wet', 'gain')]: 0 })),
      4,
    );
    assert.true(rms(dry, 0.9, 1.5) < 1e-5, 'with the reverb off it is gone');

    const silent = await renderDoc(muted(doc), 4);
    assert.true(rms(silent) < 1e-6, 'mute silences the drums and the reverb');
  });

  test('Drum bus: its level and compressor act on the three drums together; its level does not reach the parallel reverb', async function (assert) {
    const track = drumBusTrack('');
    const lone = withPattern(
      withPattern(withPattern(track, 'kicks', EMPTY16), 'hats', EMPTY16),
      'snares',
      ONE_HIT,
    );
    const open = await renderTrack(lone);
    const down = await renderTrack(withValues(lone, { [busKey('drums')]: 0 }));
    assert.true(rms(open, 0.5, 0.7) > 0.01, 'the snare');
    assert.true(
      rms(down, 0.5, 0.55) < 0.2 * rms(open, 0.5, 0.55),
      'the bus level takes the dry drums down',
    );
    assert.true(
      rms(down, 0.9, 1.5) > 0.8 * rms(open, 0.9, 1.5),
      'and not the reverb, which is fed before the level',
    );

    // the compressor works on the sum of the drums
    const peakOf = (buffer: AudioBuffer): number => peak(buffer, 0, 4);
    const free = await renderTrack(
      withValues(track, { [controlKey('#glue', 'threshold')]: 0 }),
    );
    const squeezed = await renderTrack(
      withValues(track, {
        [controlKey('#glue', 'threshold')]: -50,
        [controlKey('#glue', 'ratio')]: 20,
      }),
    );
    assert.true(peakOf(squeezed) < 0.8 * peakOf(free), 'a lower threshold');
  });

  test('Kit through one chain: four sequences of different lengths, each heard, all through the one chain', async function (assert) {
    const track = kitChainTrack('');
    const h = await startProject(projectOf(track), 1);
    assert.deepEqual(
      h.runner.stepGrids(track.id).map((g) => [g.name, g.steps.length]),
      [
        ['kicks', 16],
        ['snares', 12],
        ['hats', 5],
        ['claps', 7],
      ],
    );
    const rows = h.runner.chainGraph(track.id)!.rows;
    const kit = rows.find((row) => row.bus === 'kit');
    assert.deepEqual(
      kit?.nodes.map((n) => n.type),
      ['lowpass', 'overdrive', 'delay'],
      'one chain of three effects',
    );
    assert.strictEqual(
      rows.filter(
        (row) =>
          row.destination.kind === 'bus' && row.destination.name === 'kit',
      ).length,
      4,
      'four samplers feed it',
    );

    // each sequence plays its own drum: take the others away and what is left is that drum
    const justThe = (name: string) =>
      Object.entries(KIT_CHAIN_PATTERNS).reduce(
        (t, [grid, steps]) =>
          grid === name
            ? t
            : withPattern(
                t,
                grid,
                steps.map(() => 0),
              ),
        track,
      );
    const sounds: AudioBuffer[] = [];
    for (const name of ['kicks', 'snares', 'hats', 'claps']) {
      const buffer = await renderTrack(justThe(name), 3);
      assert.true(rms(buffer) > 0.005, `${name} sound`);
      sounds.push(buffer);
    }
    assert.true(difference(sounds[0]!, sounds[1]!) > 0.5 * rms(sounds[0]!));

    // the effects are shared: one control changes all four (the echo of every drum: the sum differs)
    const all = await renderTrack(track, 3);
    const noFilter = await renderTrack(
      withValues(track, { [controlKey('#filter', 'frequency')]: 300 }),
      3,
    );
    assert.true(
      difference(all, noFilter) > 0.2 * rms(all),
      'the shared filter',
    );
    const clean = await renderTrack(
      withValues(track, {
        [controlKey('#dirt', 'drive')]: 0,
        [controlKey('#echo', 'mix')]: 0,
      }),
      3,
    );
    assert.true(difference(all, clean) > 0.1 * rms(all), 'drive and echo');
  });
});

import { module, test } from 'qunit';
import { HOST_PAN_ID } from 'client-v2/audio/runner';
import { STARTERS, emptyProject } from 'client-v2/project/starters';
import { PROJECT_SCOPE } from 'client-v2/project/schema';
import { STARTER_TEXTS } from 'client-v2/help/starters-text';
import { difference } from 'client-v2/tests/helpers/preset-render';
import {
  rms,
  startProject,
  type Harness,
} from 'client-v2/tests/helpers/runner';

module('Unit | Starter projects', function () {
  test('every starter has a name and a description', function (assert) {
    assert.deepEqual(
      STARTERS.map((starter) => starter.id).sort(),
      Object.keys(STARTER_TEXTS).sort(),
    );
  });

  for (const starter of STARTERS) {
    test(`${starter.id} builds with no error or warning, and has steps`, async function (assert) {
      const doc = starter.build();
      assert.strictEqual(doc.name, STARTER_TEXTS[starter.id].name);
      const h = await startProject(doc, 1);
      for (const id of [PROJECT_SCOPE, ...doc.tracks.map((t) => t.id)]) {
        assert.strictEqual(h.runner.error(id), null, `${id} has no error`);
        assert.deepEqual(h.runner.warnings(id), [], `${id} has no warnings`);
        assert.true(h.runner.isBuilt(id), `${id} is built`);
      }
      for (const track of doc.tracks) {
        assert.true(
          h.runner.stepGrids(track.id).length > 0,
          `${track.id} has a step grid`,
        );
        assert.true(
          [...h.engine.scope(track.id).select('*')].some(
            (node) => node.id !== HOST_PAN_ID,
          ),
          `${track.id} made nodes`,
        );
      }
    });
  }

  test('sound-rotation makes a sampler for every sound of the pool, none missing; its slider chooses the one the steps play', async function (assert) {
    const doc = STARTERS.find((s) => s.id === 'sound-rotation')!.build();
    const pool = Object.keys(doc.samples);
    const shown: string[] = [];
    const h = await startProject(doc, 3, [], {}, new Map(), {
      showWaveform: (_scope, key) => shown.push(key),
    });
    const samplers = [...h.engine.scope('t-rotation').select('sampler')].sort(
      (a, b) => a.id.localeCompare(b.id),
    );
    assert.deepEqual(
      samplers.map((node) => node.buffer?.key),
      pool,
      'hit0 is sounds()[0], hit1 sounds()[1], ...',
    );
    assert.deepEqual(h.runner.missingSamples(), [], 'no sound missing');
    assert.deepEqual(h.runner.missingFiles(), []);
    assert.strictEqual(h.runner.waveforms('t-rotation').length, pool.length);
    const slider = h.runner
      .allControls('t-rotation')
      .find((control) => control.key === 'pick')!;
    assert.strictEqual(slider.label, 'sound');
    assert.strictEqual(slider.value, 0);
    h.engine.transport.start();
    assert.true(rms(await h.engine.render()) > 0.001, 'it sounds');

    // the slider is a value of the project: moved, it changes which sampler is played
    const played = async (pick: number): Promise<string[]> => {
      const seen: string[] = [];
      (globalThis as unknown as { __rotation: string[] }).__rotation = seen;
      try {
        const noting = {
          ...doc,
          tracks: doc.tracks.map((track) => ({
            ...track,
            script: track.script.replace(
              '.trigger();',
              ".trigger(); __rotation.push('hit' + Math.round(pick.value));",
            ),
          })),
        };
        const again = await startProject(noting, 3);
        again.apply({
          type: 'setControlValue',
          scope: 't-rotation',
          key: 'pick',
          value: pick,
        });
        again.engine.transport.start();
        await again.engine.render();
        assert.strictEqual(
          again.doc.tracks[0]!.values.controls['pick']?.value,
          pick,
          'stored in the project',
        );
      } finally {
        delete (globalThis as unknown as { __rotation?: string[] }).__rotation;
      }
      return seen;
    };
    // its lane: a sampler for each step
    assert.strictEqual(
      h.runner.allControls('t-rotation').find((c) => c.key === 'pick')!.lane
        ?.steps,
      16,
      'the slider has a lane',
    );
    for (const pick of [0, 3]) {
      const seen = await played(pick);
      assert.true(seen.length > 2, `${seen.length} hits`);
      assert.deepEqual([...new Set(seen)], [`hit${pick}`]);
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.strictEqual(
      shown[0],
      '#hit0 › waveform',
      'the editor shows the picked sampler',
    );
    h.apply({
      type: 'setControlValue',
      scope: 't-rotation',
      key: 'pick',
      value: 4,
    });
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.strictEqual(
      shown.at(-1),
      '#hit4 › waveform',
      'and follows the slider',
    );
    assert.true(
      h.runner.waveforms('t-rotation').every((view) => !view.soundStored),
      'nothing stored: the script chooses',
    );
  });

  module('sound-rotation: all and choke', function () {
    const TRACK = 't-rotation';
    const doc = () => STARTERS.find((s) => s.id === 'sound-rotation')!.build();
    const hits = (h: Harness) =>
      [...h.engine.scope(TRACK).select('sampler')].sort((a, b) =>
        a.id.localeCompare(b.id),
      );
    const set = (h: Harness, key: string, value: number | boolean): void =>
      h.apply({ type: 'setControlValue', scope: TRACK, key, value });

    test('start all, end all and loop all each change every sampler, and the editors show those same controls', async function (assert) {
      const h = await startProject(doc(), 1);
      assert.strictEqual(h.runner.error(TRACK), null);
      assert.deepEqual(h.runner.warnings(TRACK), []);
      const all = hits(h);
      assert.true(all.length > 3);
      const controls = h.runner.allControls(TRACK);
      assert.deepEqual(
        ['start all', 'end all', 'loop all', 'choke'].map(
          (label) => controls.find((c) => c.label === label)?.key,
        ),
        ['sampler › start', 'sampler › end', 'sampler › loop', 'choke'],
      );

      set(h, 'sampler › start', 0.05);
      set(h, 'sampler › end', 0.4);
      set(h, 'sampler › loop', true);
      for (const node of all) {
        assert.strictEqual(node.param('start').value, 0.05, `${node.id} start`);
        assert.strictEqual(node.param('end').value, 0.4, `${node.id} end`);
        assert.true(node.param('loop').value, `${node.id} loop`);
      }
      // the value in effect is the one every editor shows: its handles are these controls
      for (const view of h.runner.waveforms(TRACK)) {
        assert.strictEqual(view.params['start']?.key, 'sampler › start');
        assert.strictEqual(view.params['start']?.value, 0.05);
        assert.strictEqual(view.params['end']?.value, 0.4);
        assert.true(view.params['loop']?.value);
      }
    });

    /**
     * Which samplers were told to stop, and when, over a render: the script's own release call is noted
     * (the document's script is given a line that writes what it asks to a list).
     */
    async function chokes(on: boolean, pool?: (h: Harness) => void) {
      const released: Array<{ id: string; at: number }> = [];
      const steps: number[] = [];
      const g = globalThis as unknown as Record<string, unknown>;
      g['__released'] = released;
      g['__steps'] = steps;
      try {
        const base = doc();
        const noting = {
          ...base,
          tracks: base.tracks.map((track) => ({
            ...track,
            script: track.script
              .replace(
                "__('#hit' + i).release({ at: ev.time })",
                "(__released.push({ id: 'hit' + i, at: ev.time }), __('#hit' + i).release({ at: ev.time }))",
              )
              .replace(
                "__('#hit' + n).trigger();",
                "__steps.push(ev.time); __('#hit' + n).trigger();",
              ),
          })),
        };
        const h = await startProject(noting, 2);
        if (on) set(h, 'choke', true);
        pool?.(h);
        if (pool) await new Promise((resolve) => setTimeout(resolve, 80));
        released.length = 0;
        steps.length = 0;
        h.engine.transport.start();
        await h.engine.render();
        return { h, released, steps };
      } finally {
        delete g['__released'];
        delete g['__steps'];
      }
    }

    test('choke on: each step stops the other samplers at its own time; off: nothing is stopped', async function (assert) {
      const off = await chokes(false);
      assert.strictEqual(off.released.length, 0, 'voices overlap as before');
      assert.true(off.steps.length > 2);

      const on = await chokes(true);
      const count = hits(on.h).length;
      assert.true(on.steps.length > 2);
      assert.strictEqual(
        on.released.length,
        on.steps.length * (count - 1),
        'every other sampler, once per step',
      );
      assert.false(
        on.released.some((r) => r.id === 'hit0'),
        'never the one the step plays (pick 0)',
      );
      for (const step of on.steps) {
        assert.strictEqual(
          on.released.filter((r) => r.at === step).length,
          count - 1,
          `all at the step’s own time, ${step}`,
        );
      }
    });

    test('choke ends a sampler that is looping when the next step plays another; with choke off it goes on, and Stop silences it', async function (assert) {
      const tail = async (choke: boolean): Promise<number> => {
        const h = await startProject(doc(), 3);
        set(h, 'choke', choke);
        set(h, 'sampler › loop', true);
        // another sampler is sounding, on a loop, from the start
        hits(h)[0]!.param('gain').set(0); // (the steps play hit0, silently: only the loop is heard)
        hits(h)[1]!.trigger({ at: 0 });
        h.engine.transport.start();
        const out = await h.engine.render();
        return rms(out, 2, 3);
      };
      const off = await tail(false);
      const on = await tail(true);
      assert.true(off > 0.01, 'looping samplers keep sounding');
      assert.true(on < off * 0.2, `choked: ${on} against ${off}`);

      // Stop silences what loops (this is what the transport's Stop does)
      const h = await startProject(doc(), 1);
      set(h, 'sampler › loop', true);
      h.engine.transport.stop();
      hits(h)[1]!.trigger();
      h.runner.silence();
      assert.true(
        rms(await h.engine.render(), 0.1, 1) < 1e-6,
        'nothing is left after silence()',
      );
    });

    test('a pool change builds the samplers again and the controls still reach all of them, and choke still works', async function (assert) {
      const { h, released, steps } = await chokes(true, (h) =>
        h.apply({ type: 'removeSample', name: 'kick' }),
      );
      const now = hits(h);
      assert.strictEqual(now.length, Object.keys(h.doc.samples).length);
      assert.strictEqual(h.runner.error(TRACK), null);
      assert.true(steps.length > 2);
      assert.strictEqual(
        released.length,
        steps.length * (now.length - 1),
        'still chokes the others after the pool changed',
      );
      set(h, 'sampler › end', 0.3);
      for (const node of now) assert.strictEqual(node.param('end').value, 0.3);
    });
  });

  test('the empty project has no tracks and builds', async function (assert) {
    const h = await startProject(emptyProject(), 1);
    assert.strictEqual(h.runner.error(PROJECT_SCOPE), null);
  });

  test('sends: each drum track has reverb and delay knobs; with the stored amounts it is wet, with them at 0 it is dry', async function (assert) {
    const doc = STARTERS.find((starter) => starter.id === 'sends')!.build();
    assert.deepEqual(
      doc.tracks.map((t) => t.id),
      ['t-kick', 't-snare', 't-hat', 't-clap'],
    );
    const h = await startProject(doc, 3);
    for (const track of doc.tracks) {
      assert.strictEqual(h.runner.error(track.id), null, `${track.id} runs`);
      const labels = h.runner
        .allControls(track.id)
        .map((control) => control.label);
      assert.true(labels.includes('reverb'), `${track.id} has a reverb knob`);
      assert.true(labels.includes('delay'), `${track.id} has a delay knob`);
    }
    const sent = (id: string, bus: string): unknown =>
      h.runner.allControls(id).find((control) => control.label === bus)?.value;
    assert.strictEqual(sent('t-snare', 'reverb'), 0.6, 'stored amounts');
    assert.strictEqual(sent('t-clap', 'delay'), 0.5);
    assert.strictEqual(sent('t-kick', 'reverb'), 0, 'the kick stays dry');
    const rows = h.runner.chainGraph('t-clap')!.rows;
    assert.deepEqual(
      rows
        .filter((row) => row.destination.kind === 'bus')
        .map((row) => (row.destination as { name: string }).name)
        .sort(),
      ['channel', 'delay', 'reverb'],
      'the clap sends to the project’s two buses',
    );

    const wet = await h.render();
    const dry = await (
      await startProject(
        {
          ...doc,
          tracks: doc.tracks.map((track) => ({
            ...track,
            values: {
              controls: Object.fromEntries(
                Object.entries(track.values.controls).map(([key, value]) => [
                  key,
                  key.endsWith('-send › gain') ? { value: 0 } : value,
                ]),
              ),
            },
          })),
        },
        3,
      )
    ).render();
    assert.true(Math.min(rms(wet), rms(dry)) > 0.005, 'both sound');
    assert.true(
      difference(wet, dry) > 0.1 * rms(dry),
      `the reverb and echoes make a different, wetter sound (${difference(wet, dry)} against ${rms(dry)})`,
    );
  });
});

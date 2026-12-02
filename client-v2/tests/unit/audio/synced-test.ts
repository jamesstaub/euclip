import { module, test } from 'qunit';
import type { Param } from 'cracked-up';
import type { ControlView } from 'client-v2/audio/runner';
import {
  NOTE_LENGTHS,
  lengthAt,
  lengthIndex,
  mapping,
  parseNoteLength,
  syncedLengths,
} from 'client-v2/controls/modes';
import { domainOf, storedOf } from 'client-v2/controls/view';
import { scaleToControl } from 'client-v2/midi/mapping';
import { buildExport, parseEuclipFile } from 'client-v2/project/file';
import { applyOperation, type Operation } from 'client-v2/project/operations';
import {
  controlKey,
  emptyValues,
  PROJECT_SCOPE,
  type ProjectDocument,
  type Snapshot,
  type StoredValue,
} from 'client-v2/project/schema';
import { captureValues, recallOperations } from 'client-v2/project/snapshots';
import {
  arrayDefaultProject,
  startProject,
  type Harness,
} from 'client-v2/tests/helpers/runner';

const ONE = 't-1';
const TIME = controlKey('#d', 'time');
const RATE = controlKey('#l', 'frequency');
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

/** A delay whose time is a note length in the script, and a control for it. */
const DELAY = `__().sampler({ id: 's', buffer: 'kick' }).delay({ id: 'd', time: '1/8d', feedback: 0.3, mix: 0.5 }).to('channel');
slider('#d', 'time');
`;
const LFO = `__().lfo({ id: 'l', frequency: '1/2' });
slider('#l', 'frequency');
`;
const LANE = `__.transport.sequence('steps', { steps: 8, step: '1/8' }, () => {});
stepGrid('steps');
`;

function oneTrack(script: string, bpm = 120): ProjectDocument {
  return {
    ...arrayDefaultProject(),
    bpm,
    script: '',
    tracks: [
      { id: ONE, name: 'one', script, level: 1, pan: 0, values: emptyValues() },
    ],
  };
}

function control(h: Harness, key: string): ControlView {
  const found = h.runner.allControls(ONE).find((view) => view.key === key);
  if (!found) throw new Error(`No control ${key}`);
  return found;
}

function paramOf(h: Harness, id: string, name: string): Param {
  const node = [...h.engine.scope(ONE).select(`#${id}`)][0];
  if (!node) throw new Error(`No #${id}`);
  return node.param(name);
}

function storedIn(h: Harness, key: string): StoredValue | undefined {
  return h.doc.tracks[0]!.values.controls[key]?.value;
}

function move(h: Harness, key: string, value: StoredValue): void {
  h.apply({ type: 'setControlValue', scope: ONE, key, value });
}

/** What choosing a unit from the control's menu does: its operations, one after another. */
function choose(h: Harness, key: string, choice: string): Operation[] {
  const operations = h.runner.modeOperations(ONE, key, choice);
  for (const operation of operations) h.apply(operation);
  return operations;
}

/** Undo, redo and loading bring a document back whole: the engine follows it. */
async function replace(h: Harness, doc: ProjectDocument): Promise<void> {
  h.doc = doc;
  await h.runner.sync();
}

module('Unit | Audio | a control in note lengths', function () {
  test('the list: shortest first for a time, longest first for a rate; as typed and back', function (assert) {
    assert.deepEqual(
      [...NOTE_LENGTHS],
      [
        '1/32',
        '1/16t',
        '1/16',
        '1/8t',
        '1/16d',
        '1/8',
        '1/4t',
        '1/8d',
        '1/4',
        '1/4d',
        '1/2',
        '1 bar',
        '2 bars',
        '4 bars',
      ],
    );
    assert.strictEqual(syncedLengths('seconds')[0], '1/32');
    assert.strictEqual(syncedLengths('period')[0], '4 bars');
    assert.strictEqual(
      lengthAt(lengthIndex('1/8d', 'period'), 'period'),
      '1/8d',
    );
    const time = mapping('synced', { min: 0, max: 5, syncAs: 'seconds' });
    assert.strictEqual(time.format(time.toValue(0)), '1/32');
    assert.strictEqual(time.format(time.toValue(1)), '4 bars');
    assert.true(time.discrete);
    for (const [typed, length] of [
      ['1/8d', '1/8d'],
      ['1/8 dotted', '1/8d'],
      ['1/4 triplet', '1/4t'],
      ['bar', '1 bar'],
      ['2 bars', '2 bars'],
      ['1 BAR', '1 bar'],
    ] as const) {
      assert.strictEqual(parseNoteLength(typed), length, typed);
      assert.strictEqual(
        time.format(time.parse(typed) ?? -1),
        length,
        `parsed ${typed}`,
      );
    }
    assert.strictEqual(parseNoteLength('1/7'), null);
    assert.strictEqual(time.parse('soon'), null);
  });

  test('a script that gives a note length shows the control synced at it; nothing is stored; Reset returns to it', async function (assert) {
    const h = await startProject(oneTrack(DELAY), 1);
    const view = control(h, TIME);
    assert.strictEqual(view.mode, 'synced');
    assert.strictEqual(view.value, '1/8d');
    assert.strictEqual(view.choice, 'synced');
    assert.true(view.modes.includes('synced'));
    assert.deepEqual(
      view.choices.map((choice) => choice.id),
      ['seconds', 'ms', 'steps', 'synced'],
    );
    assert.false(view.stored);
    assert.strictEqual(domainOf(view), lengthIndex('1/8d'));
    assert.strictEqual(paramOf(h, 'd', 'time').synced, '1/8d');
    assert.true(near(Number(paramOf(h, 'd', 'time').value), 0.375));
    assert.strictEqual(
      h.runner.effectiveValues(ONE)[TIME]?.value,
      '1/8d',
      'a snapshot takes the length the script gives',
    );

    move(h, TIME, '1/4');
    assert.strictEqual(storedIn(h, TIME), '1/4', 'the length is stored');
    assert.strictEqual(typeof storedIn(h, TIME), 'string');
    assert.strictEqual(paramOf(h, 'd', 'time').synced, '1/4');
    assert.true(near(Number(paramOf(h, 'd', 'time').value), 0.5));
    assert.strictEqual(control(h, TIME).value, '1/4');
    assert.strictEqual(control(h, TIME).effective, null);

    h.apply({ type: 'resetControl', scope: ONE, key: TIME });
    await h.runner.run(ONE, true);
    assert.strictEqual(control(h, TIME).value, '1/8d', 'back to the script’s');
    assert.strictEqual(control(h, TIME).mode, 'synced');
    assert.strictEqual(paramOf(h, 'd', 'time').synced, '1/8d');
  });

  test('a number in the script: the control is in seconds; the mode can be switched both ways, and what is stored follows', async function (assert) {
    const h = await startProject(oneTrack(DELAY.replace("'1/8d'", '0.5')), 1);
    assert.strictEqual(control(h, TIME).mode, 'seconds');
    assert.strictEqual(control(h, TIME).value, 0.5);
    assert.strictEqual(paramOf(h, 'd', 'time').synced, null);

    // into note lengths: the one nearest what it is now (0.5 s is a quarter at 120)
    const into = choose(h, TIME, 'synced');
    assert.strictEqual(
      into.length,
      2,
      'the choice, and the value that goes with it',
    );
    assert.strictEqual(control(h, TIME).mode, 'synced');
    assert.strictEqual(storedIn(h, TIME), '1/4');
    assert.strictEqual(paramOf(h, 'd', 'time').synced, '1/4');
    assert.deepEqual(
      h.derived,
      [],
      'a menu choice is the person’s: nothing derived',
    );

    // and out of them: the seconds it comes to now, in the unit chosen
    choose(h, TIME, 'ms');
    assert.strictEqual(control(h, TIME).mode, 'ms');
    assert.strictEqual(typeof storedIn(h, TIME), 'number');
    assert.true(near(Number(storedIn(h, TIME)), 0.5));
    assert.strictEqual(
      paramOf(h, 'd', 'time').synced,
      null,
      'a number un-syncs',
    );
    assert.true(near(Number(paramOf(h, 'd', 'time').value), 0.5));

    // between two unsynced units: the choice alone
    assert.strictEqual(choose(h, TIME, 'seconds').length, 1);

    // 0.4 s is nearest the dotted eighth (0.375)
    move(h, TIME, 0.4);
    choose(h, TIME, 'synced');
    assert.strictEqual(storedIn(h, TIME), '1/8d');
  });

  test('a tempo change moves the seconds and writes nothing: no stored value, no operation, the same document', async function (assert) {
    const h = await startProject(oneTrack(DELAY), 1);
    const param = paramOf(h, 'd', 'time');
    const before = JSON.stringify(h.doc);
    const changes: boolean[] = [];
    param.on('change', (change) => changes.push(change.fromTempo === true));
    assert.true(near(Number(param.value), 0.375));

    h.apply({ type: 'setBpm', bpm: 90 });
    assert.true(near(Number(param.value), 0.5), 'a dotted eighth at 90 bpm');
    assert.deepEqual(changes, [true], 'the library said it was the tempo');
    assert.strictEqual(param.synced, '1/8d');
    assert.strictEqual(control(h, TIME).value, '1/8d');
    assert.strictEqual(control(h, TIME).effective, null);
    assert.deepEqual(h.derived, [], 'nothing dispatched (no undo step)');
    assert.strictEqual(
      JSON.stringify({ ...h.doc, bpm: 120 }),
      before,
      'the document holds what it held, apart from the tempo',
    );

    // with a length stored: the same
    move(h, TIME, '1/4');
    h.apply({ type: 'setBpm', bpm: 60 });
    assert.true(near(Number(param.value), 1));
    assert.strictEqual(storedIn(h, TIME), '1/4', 'still the length');
    assert.deepEqual(h.derived, []);
  });

  test('a tempo change changes the delay that is heard', async function (assert) {
    // a kick into a fully wet delay with no feedback: it is heard one delay time late
    const script = `__().sampler({ id: 's', buffer: 'kick' }).delay({ id: 'd', time: '1/8d', feedback: 0, mix: 1 }).to('channel');`;
    const echoAt = async (bpm: number): Promise<number> => {
      const h = await startProject(oneTrack(script, bpm), 2);
      h.engine.transport.stop();
      [...h.engine.scope(ONE).select('#s')][0]!.trigger();
      const buffer = await h.render();
      const data = buffer.getChannelData(0);
      const first = data.findIndex((sample) => Math.abs(sample) > 0.02);
      return first / buffer.sampleRate;
    };
    const fast = await echoAt(120);
    const slow = await echoAt(60);
    assert.true(Math.abs(fast - 0.375) < 0.02, `${fast}`);
    assert.true(Math.abs(slow - 0.75) < 0.02, `${slow}`);
  });

  test('a tempo change while the project plays does not touch the control, but the sound follows', async function (assert) {
    const h = await startProject(oneTrack(DELAY), 1);
    const node = paramOf(h, 'd', 'time');
    h.apply({ type: 'setBpm', bpm: 240 });
    assert.true(near(Number(node.value), 0.1875));
    h.apply({ type: 'setBpm', bpm: 120 });
    assert.true(near(Number(node.value), 0.375));
  });

  test('snapshots: recalling puts the length back, and it was taken as the length', async function (assert) {
    const h = await startProject(oneTrack(DELAY), 1);
    move(h, TIME, '1/4');
    const values = captureValues(h.doc, PROJECT_SCOPE);
    assert.strictEqual(values[ONE]?.controls?.[TIME], '1/4');
    const snapshot = {
      id: 'snap_1',
      name: 'one',
      scope: PROJECT_SCOPE,
      values,
    } as unknown as Snapshot;
    move(h, TIME, '1/2');
    assert.strictEqual(paramOf(h, 'd', 'time').synced, '1/2');
    for (const operation of recallOperations(h.doc, snapshot)) {
      h.apply(operation);
    }
    assert.strictEqual(storedIn(h, TIME), '1/4');
    assert.strictEqual(paramOf(h, 'd', 'time').synced, '1/4');
    assert.true(near(Number(paramOf(h, 'd', 'time').value), 0.5));
    assert.strictEqual(control(h, TIME).value, '1/4');

    // a snapshot of a control never moved has the script's length: recalling it after a move gives it back
    const fresh = await startProject(oneTrack(DELAY), 1);
    const effective = fresh.runner.effectiveValues(ONE);
    move(fresh, TIME, '1/2');
    const asTaken = {
      id: 'snap_2',
      name: 'two',
      scope: PROJECT_SCOPE,
      values: { [ONE]: { controls: { [TIME]: effective[TIME]!.value! } } },
    } as unknown as Snapshot;
    for (const operation of recallOperations(fresh.doc, asTaken)) {
      fresh.apply(operation);
    }
    assert.strictEqual(paramOf(fresh, 'd', 'time').synced, '1/8d');
  });

  test('undo, redo and loading: the document comes back whole, and the control and the sound with it', async function (assert) {
    const h = await startProject(oneTrack(DELAY), 1);
    const start = h.doc;
    move(h, TIME, '1/4');
    const moved = h.doc;
    assert.notStrictEqual(moved, start);

    await replace(h, start); // undo
    assert.strictEqual(control(h, TIME).value, '1/8d');
    assert.strictEqual(paramOf(h, 'd', 'time').synced, '1/8d');
    await replace(h, moved); // redo
    assert.strictEqual(control(h, TIME).value, '1/4');
    assert.strictEqual(paramOf(h, 'd', 'time').synced, '1/4');

    // a mode switch undoes in one step, mode and value together
    const seconds = applyOperation(
      applyOperation(moved, {
        type: 'setControlOptions',
        scope: ONE,
        key: TIME,
        options: { mode: 'seconds' },
      }),
      { type: 'setControlValue', scope: ONE, key: TIME, value: 0.5 },
    );
    await replace(h, seconds);
    assert.strictEqual(control(h, TIME).mode, 'seconds');
    assert.strictEqual(paramOf(h, 'd', 'time').synced, null);
    await replace(h, moved);
    assert.strictEqual(control(h, TIME).mode, 'synced');
    assert.strictEqual(paramOf(h, 'd', 'time').synced, '1/4');
  });

  test('a project file keeps the length: saved, read back, and the control is where it was', async function (assert) {
    const h = await startProject(oneTrack(DELAY), 1);
    move(h, TIME, '1/2');
    const bytes = await buildExport(h.doc, {} as never);
    const { doc } = parseEuclipFile(bytes);
    assert.strictEqual(doc.tracks[0]!.values.controls[TIME]?.value, '1/2');
    const loaded = await startProject(doc, 1);
    assert.strictEqual(control(loaded, TIME).value, '1/2');
    assert.strictEqual(paramOf(loaded, 'd', 'time').synced, '1/2');
    // a length stored for a parameter that takes none (the script changed) is left alone, not an error
    const changed = oneTrack(
      `__().sampler({ id: 's', buffer: 'kick' }).lowpass({ id: 'd', frequency: 800 }).to('channel');
slider('#d', 'frequency');`,
    );
    changed.tracks[0]!.values.controls[controlKey('#d', 'frequency')] = {
      value: '2 bars',
    };
    const quiet = await startProject(changed, 1);
    assert.strictEqual(quiet.runner.error(ONE), null);
  });

  test('MIDI: a controller travels the list, in the control’s order', async function (assert) {
    const h = await startProject(oneTrack(DELAY + LFO), 1);
    const time = control(h, TIME);
    assert.strictEqual(scaleToControl(time, 0), '1/32');
    assert.strictEqual(scaleToControl(time, 127), '4 bars');
    const middle = scaleToControl(time, 64);
    assert.true(NOTE_LENGTHS.includes(middle as string));
    const seen = new Set<string>();
    for (let raw = 0; raw <= 127; raw++) {
      seen.add(scaleToControl(time, raw) as string);
    }
    assert.strictEqual(
      seen.size,
      NOTE_LENGTHS.length,
      'every length is reached',
    );
    // a rate: up is faster
    const rate = control(h, RATE);
    assert.strictEqual(scaleToControl(rate, 0), '4 bars');
    assert.strictEqual(scaleToControl(rate, 127), '1/32');
  });

  test('a rate: the LFO’s frequency in note lengths, a period, slow to fast; up is faster', async function (assert) {
    const h = await startProject(oneTrack(LFO), 1);
    const view = control(h, RATE);
    assert.strictEqual(view.mode, 'synced');
    assert.strictEqual(view.value, '1/2');
    assert.strictEqual(
      view.meta.kind === 'number' ? view.meta.syncAs : undefined,
      'period',
    );
    assert.true(
      near(Number(paramOf(h, 'l', 'frequency').value), 1),
      'a cycle per half note: 1 Hz at 120',
    );
    const map = mapping(view.mode, view.meta as never);
    const hz: number[] = [];
    for (let step = 0; step <= 13; step++) {
      move(h, RATE, storedOf(control(h, RATE), step));
      hz.push(Number(paramOf(h, 'l', 'frequency').value));
    }
    assert.deepEqual(
      hz,
      [...hz].sort((a, b) => a - b),
      'each step up is a faster rate',
    );
    assert.strictEqual(map.format(0), '4 bars');
    assert.strictEqual(map.format(13), '1/32');
    // the unsynced unit is there too
    assert.deepEqual(
      control(h, RATE).choices.map((choice) => choice.id),
      ['hz', 'synced'],
    );
    choose(h, RATE, 'hz');
    assert.strictEqual(typeof storedIn(h, RATE), 'number');
    assert.strictEqual(control(h, RATE).mode, 'hz');
  });

  test('held at the end of the range: a length too long for the tempo says so, and the length stays', async function (assert) {
    const h = await startProject(oneTrack(DELAY), 1);
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      const param = paramOf(h, 'd', 'time');
      const max = param.meta.kind === 'number' ? param.meta.max : 0;
      assert.strictEqual(control(h, TIME).clamped, undefined, 'not at first');
      h.apply({ type: 'setBpm', bpm: 20 });
      move(h, TIME, '4 bars'); // 12 s
      assert.true(max < 12, `the delay holds up to ${max} s`);
      assert.deepEqual(control(h, TIME).clamped, { value: max, bound: 'max' });
      assert.strictEqual(
        control(h, TIME).value,
        '4 bars',
        'the control still holds the length',
      );
      assert.strictEqual(storedIn(h, TIME), '4 bars');
      // a length that fits is not held, whatever the tempo
      h.apply({ type: 'setBpm', bpm: 120 });
      move(h, TIME, '1/4');
      assert.strictEqual(control(h, TIME).clamped, undefined);
      assert.true(near(Number(param.value), 0.5));
    } finally {
      console.warn = warn;
    }
  });

  test('lanes: not on a synced control (its steps are numbers); kept for when it is in a number unit again', async function (assert) {
    const h = await startProject(
      oneTrack(DELAY.replace("'1/8d'", '0.5') + LANE),
      1,
    );
    assert.ok(control(h, TIME).lane, 'in seconds it has a lane');
    h.apply({
      type: 'setControlOptions',
      scope: ONE,
      key: TIME,
      options: { stepValues: [0.1, null, 0.2, null, null, null, null, null] },
    });
    assert.strictEqual(control(h, TIME).lane?.locked, 2);

    choose(h, TIME, 'synced');
    assert.strictEqual(control(h, TIME).lane, undefined, 'synced: no lane');
    assert.deepEqual(
      h.runner.lanes(ONE, 'steps').map((lane) => lane.key),
      [],
    );
    assert.deepEqual(
      h.doc.tracks[0]!.values.controls[TIME]?.options?.stepValues,
      [0.1, null, 0.2, null, null, null, null, null],
      'the steps are kept',
    );
    assert.strictEqual(
      paramOf(h, 'd', 'time').synced,
      '1/4',
      'the length plays',
    );

    choose(h, TIME, 'seconds');
    assert.strictEqual(control(h, TIME).lane?.locked, 2, 'the steps are back');
  });

  test('a script that declares the mode over a number: the control shows the nearest length', async function (assert) {
    const h = await startProject(
      oneTrack(
        DELAY.replace("'1/8d'", '0.5').replace(
          "slider('#d', 'time')",
          "slider('#d', 'time', { mode: 'synced' })",
        ),
      ),
      1,
    );
    assert.strictEqual(control(h, TIME).mode, 'synced');
    assert.strictEqual(control(h, TIME).value, '1/4');
    assert.strictEqual(h.runner.warnings(ONE).length, 0);
  });
});

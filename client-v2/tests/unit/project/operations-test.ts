import { arrayDefaultProject } from 'client-v2/tests/helpers/runner';
import { module, test } from 'qunit';
import { newTrack } from 'client-v2/project/default-project';
import { applyOperation } from 'client-v2/project/operations';
import {
  controlKey,
  isProjectDocument,
  migrateProject,
  PROJECT_SCOPE,
  SCHEMA_VERSION,
  stepGridKey,
  LOOP_SLICES,
} from 'client-v2/project/schema';

const FREQUENCY = controlKey('#filter', 'frequency');

module('Unit | Project | operations', function () {
  test('the default project is a valid document', function (assert) {
    const doc = arrayDefaultProject();
    assert.true(isProjectDocument(doc));
    assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
    assert.strictEqual(doc.tracks.length, 3);
    assert.deepEqual(Object.keys(doc.samples), [
      'kick',
      'snare',
      'hat',
      'openhat',
      'clap',
      'loop',
      'cowbell',
    ]);
    assert.true(
      isProjectDocument(JSON.parse(JSON.stringify(doc))),
      'it is plain JSON',
    );
    assert.false(isProjectDocument({ ...doc, schemaVersion: 99 }));
    assert.false(isProjectDocument({ ...doc, tracks: [{ id: 'x' }] }));
    assert.false(isProjectDocument(null));
    for (const track of doc.tracks) {
      assert.true(
        track.script.includes("stepGrid('steps')"),
        `${track.name} declares its grid`,
      );
      assert.true(
        track.script.includes("slider('#filter', 'frequency')"),
        `${track.name} declares controls`,
      );
    }
  });

  test('an operation returns a new document and leaves the old one alone', function (assert) {
    const doc = arrayDefaultProject();
    const frozen = JSON.stringify(doc);
    const next = applyOperation(doc, { type: 'setBpm', bpm: 96 });

    assert.strictEqual(next.bpm, 96);
    assert.notStrictEqual(next, doc);
    assert.strictEqual(JSON.stringify(doc), frozen);
    assert.strictEqual(
      next.tracks,
      doc.tracks,
      'what did not change is shared',
    );
    assert.strictEqual(
      applyOperation(next, { type: 'setBpm', bpm: 96 }),
      next,
      'no change, same object',
    );
  });

  test('setBpm keeps the tempo a whole number in range', function (assert) {
    const doc = arrayDefaultProject();
    assert.strictEqual(applyOperation(doc, { type: 'setBpm', bpm: 0 }).bpm, 1);
    assert.strictEqual(
      applyOperation(doc, { type: 'setBpm', bpm: 9000 }).bpm,
      500,
    );
    assert.strictEqual(
      applyOperation(doc, { type: 'setBpm', bpm: 97.6 }).bpm,
      98,
    );
    assert.strictEqual(applyOperation(doc, { type: 'setBpm', bpm: NaN }), doc);
  });

  test('setScript sets a track’s script or the project’s', function (assert) {
    const doc = arrayDefaultProject();
    const a = applyOperation(doc, {
      type: 'setScript',
      scope: 't-snare',
      script: '// a',
    });
    assert.strictEqual(a.tracks[1]?.script, '// a');
    assert.strictEqual(a.tracks[0], doc.tracks[0]);
    const b = applyOperation(doc, {
      type: 'setScript',
      scope: PROJECT_SCOPE,
      script: '// b',
    });
    assert.strictEqual(b.script, '// b');
    assert.strictEqual(
      applyOperation(doc, { type: 'setScript', scope: 'nope', script: '' }),
      doc,
    );
  });

  test('tracks are added, renamed and removed', function (assert) {
    const doc = arrayDefaultProject();
    const track = newTrack('bass');
    assert.true(/^t-\w{8}$/.test(track.id), 'a generated id');
    assert.true(
      track.script.includes("stepGrid('steps')"),
      'the template declares its grid',
    );
    assert.true(
      track.script.includes("knob('#level', 'gain'"),
      'and a control',
    );
    let next = applyOperation(doc, { type: 'addTrack', track });
    assert.deepEqual(
      next.tracks.map((t) => t.name),
      ['kick', 'snare', 'hat', 'bass'],
    );
    assert.strictEqual(
      applyOperation(next, { type: 'addTrack', track }),
      next,
      'not twice',
    );

    next = applyOperation(next, {
      type: 'renameTrack',
      id: track.id,
      name: 'sub',
    });
    assert.strictEqual(next.tracks[3]?.name, 'sub');

    next = applyOperation(next, { type: 'removeTrack', id: 't-snare' });
    assert.deepEqual(
      next.tracks.map((t) => t.name),
      ['kick', 'hat', 'sub'],
    );

    const first = applyOperation(doc, { type: 'addTrack', track, index: 0 });
    assert.strictEqual(first.tracks[0]?.id, track.id);
  });

  test('the channel strip is clamped', function (assert) {
    const doc = arrayDefaultProject();
    assert.strictEqual(
      applyOperation(doc, { type: 'setTrackLevel', id: 't-kick', level: -1 })
        .tracks[0]?.level,
      0,
    );
    assert.strictEqual(
      applyOperation(doc, { type: 'setTrackPan', id: 't-kick', pan: 4 })
        .tracks[0]?.pan,
      1,
    );
    assert.strictEqual(
      applyOperation(doc, { type: 'setTrackPan', id: 't-kick', pan: -0.5 })
        .tracks[0]?.pan,
      -0.5,
    );
  });

  test('mute and solo are stored on the track, survive JSON, and a repeat changes nothing', function (assert) {
    const doc = arrayDefaultProject();
    assert.true(isProjectDocument(doc), 'a track with neither is a document');
    const muted = applyOperation(doc, {
      type: 'setTrackMute',
      id: 't-kick',
      mute: true,
    });
    const both = applyOperation(muted, {
      type: 'setTrackSolo',
      id: 't-kick',
      solo: true,
    });
    assert.true(both.tracks[0]?.mute);
    assert.true(both.tracks[0]?.solo);
    assert.notOk(both.tracks[1]?.mute, 'only that track');
    assert.strictEqual(
      applyOperation(both, { type: 'setTrackMute', id: 't-kick', mute: true }),
      both,
      'no change, no new document',
    );
    const stored = JSON.parse(JSON.stringify(both)) as unknown;
    assert.true(isProjectDocument(stored));
    assert.true((stored as typeof both).tracks[0]?.mute);
    assert.true(
      applyOperation(both, { type: 'setTrackLevel', id: 't-kick', level: 0.3 })
        .tracks[0]?.mute,
      'the level does not touch them',
    );
  });

  test('a control’s value is stored by key, and reset forgets it', function (assert) {
    const doc = arrayDefaultProject();
    let next = applyOperation(doc, {
      type: 'setControlValue',
      scope: 't-kick',
      key: FREQUENCY,
      value: 500,
    });
    assert.deepEqual(next.tracks[0]?.values.controls, {
      [FREQUENCY]: { value: 500 },
    });
    assert.strictEqual(
      applyOperation(next, {
        type: 'setControlValue',
        scope: 't-kick',
        key: FREQUENCY,
        value: 500,
      }),
      next,
      'the same value changes nothing',
    );

    next = applyOperation(next, {
      type: 'setControlValue',
      scope: 't-kick',
      key: 'density',
      value: 0.25,
    });
    next = applyOperation(next, {
      type: 'setControlValue',
      scope: 't-kick',
      key: 'fills',
      value: true,
    });
    assert.deepEqual(Object.keys(next.tracks[0]!.values.controls), [
      FREQUENCY,
      'density',
      'fills',
    ]);

    next = applyOperation(next, {
      type: 'resetControl',
      scope: 't-kick',
      key: FREQUENCY,
    });
    assert.notOk(
      FREQUENCY in next.tracks[0]!.values.controls,
      'nothing left behind',
    );
    assert.strictEqual(
      applyOperation(next, {
        type: 'resetControl',
        scope: 't-kick',
        key: FREQUENCY,
      }),
      next,
      'resetting what is not stored changes nothing',
    );

    const project = applyOperation(doc, {
      type: 'setControlValue',
      scope: PROJECT_SCOPE,
      key: controlKey('#glue', 'ratio'),
      value: 8,
    });
    assert.deepEqual(project.values.controls, {
      '#glue › ratio': { value: 8 },
    });
  });

  test('a step grid’s pattern is a control value too, and a copy is kept', function (assert) {
    const doc = arrayDefaultProject();
    const key = stepGridKey('steps');
    const steps = [1, 1, 0, 0];
    let next = applyOperation(doc, {
      type: 'setControlValue',
      scope: 't-hat',
      key,
      value: steps,
    });
    assert.deepEqual(next.tracks[2]?.values.controls, {
      'stepGrid › steps': { value: [1, 1, 0, 0] },
    });
    steps[0] = 9;
    assert.deepEqual(next.tracks[2]?.values.controls[key]?.value, [1, 1, 0, 0]);
    assert.strictEqual(
      applyOperation(next, {
        type: 'setControlValue',
        scope: 't-hat',
        key,
        value: [1, 1, 0, 0],
      }),
      next,
      'the same pattern changes nothing',
    );
    next = applyOperation(next, { type: 'resetControl', scope: 't-hat', key });
    assert.deepEqual(next.tracks[2]?.values.controls, {});
  });

  test('a control’s own settings are kept beside its value, and survive a reset', function (assert) {
    const doc = arrayDefaultProject();
    let next = applyOperation(doc, {
      type: 'setControlOptions',
      scope: 't-kick',
      key: FREQUENCY,
      options: { mode: 'note' },
    });
    assert.deepEqual(next.tracks[0]?.values.controls[FREQUENCY], {
      options: { mode: 'note' },
    });

    next = applyOperation(next, {
      type: 'setControlValue',
      scope: 't-kick',
      key: FREQUENCY,
      value: 440,
    });
    next = applyOperation(next, {
      type: 'resetControl',
      scope: 't-kick',
      key: FREQUENCY,
    });
    assert.deepEqual(
      next.tracks[0]?.values.controls[FREQUENCY],
      { options: { mode: 'note' } },
      'the mode stays',
    );

    assert.strictEqual(
      applyOperation(next, {
        type: 'setControlOptions',
        scope: 't-kick',
        key: FREQUENCY,
        options: { mode: 'note' },
      }),
      next,
    );
    next = applyOperation(next, {
      type: 'setControlOptions',
      scope: 't-kick',
      key: FREQUENCY,
      options: { mode: undefined },
    });
    assert.notOk(
      FREQUENCY in next.tracks[0]!.values.controls,
      'a setting given as undefined is removed',
    );
  });

  test('the sample pool is edited by name', function (assert) {
    const doc = arrayDefaultProject();
    let next = applyOperation(doc, {
      type: 'setSample',
      name: 'tom',
      url: '/samples/tom.wav',
    });
    assert.deepEqual(next.samples['tom'], { url: '/samples/tom.wav' });
    next = applyOperation(next, { type: 'removeSample', name: 'tom' });
    assert.notOk('tom' in next.samples);
  });
});

module('Unit | Project | migration', function () {
  /** A document as version 1 of the app saved it. */
  function version1(): unknown {
    return {
      schemaVersion: 1,
      name: 'Saved yesterday',
      bpm: 133,
      crackedUpVersion: '0.1.0',
      script: "__.bus('main').gain.set(0.8);\n",
      values: { sequences: {} },
      tracks: [
        {
          id: 't-kick',
          name: 'kick',
          script:
            "__().sampler({ id: 'sampler', buffer: 'kick' }).to('out');\n// .to( 'out' ) and bus('out') are left as written\n",
          level: 0.5,
          pan: -0.25,
          values: {
            sequences: {
              steps: { value: [1, 1, 0, 0], code: [1, 0, 0, 0] },
              fill: { value: [0, 2], code: [0, 0] },
            },
          },
        },
        {
          id: 't-hat',
          name: 'hat',
          script: '',
          level: 1,
          pan: 0,
          values: { sequences: {} },
        },
      ],
      samples: { kick: { url: '/samples/kick.wav' } },
    };
  }

  test('a version 1 document is brought up to date', function (assert) {
    const doc = migrateProject(version1());

    assert.ok(doc, 'it loads');
    assert.true(isProjectDocument(doc));
    assert.strictEqual(doc?.schemaVersion, SCHEMA_VERSION);
    assert.deepEqual(
      doc?.samples,
      {
        kick: { url: '/samples/kick.wav' },
        loop: { url: '/samples/loop.wav', slices: [...LOOP_SLICES] },
      },
      'the built-in loop joins the pool, with its slices',
    );
    assert.strictEqual(doc?.name, 'Saved yesterday');
    assert.strictEqual(doc?.bpm, 133);
    assert.strictEqual(doc?.tracks[0]?.level, 0.5);
    assert.strictEqual(doc?.tracks[0]?.pan, -0.25);
    assert.deepEqual(
      doc?.tracks[0]?.values,
      {
        controls: {
          'stepGrid › steps': { value: [1, 1, 0, 0] },
          'stepGrid › fill': { value: [0, 2] },
        },
      },
      'step patterns become step grid values, without the copy of the script’s pattern',
    );
    assert.deepEqual(doc?.tracks[1]?.values, { controls: {} });
    assert.deepEqual(doc?.values, { controls: {} });
    assert.strictEqual(
      doc?.tracks[0]?.script,
      "__().sampler({ id: 'sampler', buffer: 'kick' }).to('channel');\n// .to( 'out' ) and bus('out') are left as written\n",
      "the generated .to('out') becomes .to('channel'), and nothing else in a script is edited",
    );
  });

  test('a version 4 document: sequencer( calls become stepGrid(, and stored patterns keep their place', function (assert) {
    const current = arrayDefaultProject();
    const old = {
      ...current,
      schemaVersion: 4,
      script: "// the master\nsequencer ('fills');\n",
      values: { controls: { 'sequencer › fills': { value: [1, 0] } } },
      tracks: [
        {
          ...current.tracks[0]!,
          script: [
            "__.transport.sequence('steps', { steps: 4 }, () => {});",
            "sequencer('steps');",
            "const grid = sequencer('more', { label: 'More' }); // sequencer('in a comment') too: it is a call",
            'my.sequencer(1); resequencer(2); const sequencer2 = 3; const text = "the sequencer is here";',
            "slider('#filter', 'frequency');",
          ].join('\n'),
          values: {
            controls: {
              'sequencer › steps': { value: [1, 1, 0, 0] },
              '#filter › frequency': { value: 900 },
            },
          },
        },
      ],
    };
    const doc = migrateProject(old);
    assert.strictEqual(doc?.schemaVersion, SCHEMA_VERSION);
    assert.strictEqual(doc?.script, "// the master\nstepGrid ('fills');\n");
    assert.deepEqual(doc?.values, {
      controls: { 'stepGrid › fills': { value: [1, 0] } },
    });
    assert.strictEqual(
      doc?.tracks[0]?.script,
      [
        "__.transport.sequence('steps', { steps: 4 }, () => {});",
        "stepGrid('steps');",
        "const grid = stepGrid('more', { label: 'More' }); // stepGrid('in a comment') too: it is a call",
        'my.sequencer(1); resequencer(2); const sequencer2 = 3; const text = "the sequencer is here";',
        "slider('#filter', 'frequency');",
      ].join('\n'),
      'only whole-word calls of sequencer( are renamed',
    );
    assert.deepEqual(doc?.tracks[0]?.values, {
      controls: {
        'stepGrid › steps': { value: [1, 1, 0, 0] },
        '#filter › frequency': { value: 900 },
      },
    });
    assert.false(
      JSON.stringify(migrateProject(arrayDefaultProject())).includes(
        'sequencer',
      ),
      'a new project has no trace of the old name',
    );
  });

  test('a current document passes through, and anything else is not opened', function (assert) {
    const current = arrayDefaultProject();
    assert.strictEqual(migrateProject(current), current);
    assert.strictEqual(
      migrateProject({ ...current, schemaVersion: 10 }),
      null,
      'a newer version',
    );
    assert.strictEqual(
      migrateProject({ schemaVersion: 1, name: 'half a document' }),
      null,
    );
    assert.strictEqual(migrateProject(null), null);
    assert.strictEqual(migrateProject('text'), null);
  });
});

module('Unit | Project | schema 7: snapshots', function () {
  test('a version 6 document migrates with no snapshots, and nothing else changes', function (assert) {
    const current = arrayDefaultProject();
    const old: Record<string, unknown> = { ...current, schemaVersion: 6 };
    delete old['snapshots'];
    const doc = migrateProject(old);
    assert.strictEqual(doc?.schemaVersion, SCHEMA_VERSION);
    assert.deepEqual(doc?.snapshots, []);
    assert.strictEqual(doc?.script, current.script);
    assert.deepEqual(doc?.tracks, current.tracks);
  });

  test('snapshots of a current document are kept, and a malformed list is not opened', function (assert) {
    const current = {
      ...arrayDefaultProject(),
      snapshots: [
        {
          id: 'snap_1',
          name: 'A',
          scope: 'project',
          values: {},
          createdAt: '2026-11-23T10:00:00Z',
        },
      ],
    };
    assert.strictEqual(migrateProject(current), current);
    assert.strictEqual(
      migrateProject({ ...current, snapshots: [{ id: 1 }] }),
      null,
    );
    assert.strictEqual(
      migrateProject({ ...current, snapshots: undefined }),
      null,
    );
  });
});

module('Unit | Project | schema 8: arrangement', function () {
  test('a version 7 document migrates to Loop mode with no sections, and nothing else changes', function (assert) {
    const current = arrayDefaultProject();
    const old: Record<string, unknown> = { ...current, schemaVersion: 7 };
    delete old['arrangement'];
    const doc = migrateProject(old);
    assert.strictEqual(doc?.schemaVersion, SCHEMA_VERSION);
    assert.deepEqual(doc?.arrangement, {
      mode: 'loop',
      loop: true,
      sections: [],
    });
    assert.deepEqual(doc?.snapshots, current.snapshots);
    assert.deepEqual(doc?.tracks, current.tracks);
  });

  test('an arrangement of a current document is kept, and a malformed one is not opened', function (assert) {
    const current = {
      ...arrayDefaultProject(),
      arrangement: {
        mode: 'song' as const,
        loop: false,
        sections: [{ id: 'sec_1', snapshotId: 'snap_1', bars: 8 }],
      },
    };
    assert.strictEqual(migrateProject(current), current);
    for (const arrangement of [
      undefined,
      { ...current.arrangement, mode: 'both' },
      { ...current.arrangement, loop: 'yes' },
      {
        ...current.arrangement,
        sections: [{ id: 'sec_1', snapshotId: 'snap_1', bars: 65 }],
      },
      {
        ...current.arrangement,
        sections: [{ id: 'sec_1', snapshotId: 'snap_1', bars: 0 }],
      },
    ]) {
      assert.strictEqual(migrateProject({ ...current, arrangement }), null);
    }
  });

  test('the section operations: add, move, bars, snapshot, remove; bars stay between 1 and 64', function (assert) {
    let doc = arrayDefaultProject();
    const add = (id: string, snapshotId = 'snap_1', bars = 4, index?: number) =>
      (doc = applyOperation(doc, {
        type: 'addSection',
        section: { id, snapshotId, bars },
        ...(index === undefined ? {} : { index }),
      }));
    add('sec_1');
    add('sec_2', 'snap_1');
    add('sec_3', 'snap_2', 99, 0);
    const ids = () => doc.arrangement.sections.map((sec) => sec.id);
    assert.deepEqual(ids(), ['sec_3', 'sec_1', 'sec_2']);
    assert.strictEqual(doc.arrangement.sections[0]!.bars, 64, 'clamped');
    assert.strictEqual(add('sec_1'), doc, 'an id is not added twice');
    doc = applyOperation(doc, { type: 'moveSection', id: 'sec_3', to: 9 });
    assert.deepEqual(ids(), ['sec_1', 'sec_2', 'sec_3']);
    doc = applyOperation(doc, { type: 'setSectionBars', id: 'sec_2', bars: 0 });
    assert.strictEqual(doc.arrangement.sections[1]!.bars, 1);
    doc = applyOperation(doc, {
      type: 'setSectionSnapshot',
      id: 'sec_2',
      snapshotId: 'snap_9',
    });
    assert.strictEqual(doc.arrangement.sections[1]!.snapshotId, 'snap_9');
    doc = applyOperation(doc, { type: 'removeSection', id: 'sec_1' });
    assert.deepEqual(ids(), ['sec_2', 'sec_3']);
    doc = applyOperation(doc, { type: 'setPlayMode', mode: 'song' });
    doc = applyOperation(doc, { type: 'setArrangementLoop', loop: false });
    assert.strictEqual(doc.arrangement.mode, 'song');
    assert.false(doc.arrangement.loop);
  });

  test('removing a snapshot takes the sections that stand on it', function (assert) {
    let doc = arrayDefaultProject();
    for (const [id, snapshotId] of [
      ['sec_1', 'snap_1'],
      ['sec_2', 'snap_2'],
      ['sec_3', 'snap_1'],
    ] as const) {
      doc = applyOperation(doc, {
        type: 'addSection',
        section: { id, snapshotId, bars: 4 },
      });
    }
    doc = {
      ...doc,
      snapshots: ['snap_1', 'snap_2'].map((id) => ({
        id,
        name: id,
        scope: 'project',
        values: {},
        createdAt: '2026-11-23T10:00:00Z',
      })),
    };
    doc = applyOperation(doc, { type: 'removeSnapshot', id: 'snap_1' });
    assert.deepEqual(
      doc.arrangement.sections.map((sec) => sec.id),
      ['sec_2'],
    );
  });
});

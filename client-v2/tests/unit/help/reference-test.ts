import { module, test } from 'qunit';
import { CONTROL_NAMES } from 'client-v2/controls/script-api';
import { REFERENCE_TEXT } from 'client-v2/help/reference-text';
import { POLL_MIN_INTERVAL_MS } from 'client-v2/audio/engine-nodes';
import { emptyValues, type ProjectDocument } from 'client-v2/project/schema';
import {
  arrayDefaultProject,
  startProject,
} from 'client-v2/tests/helpers/runner';
import { compile } from 'client-v2/audio/compile';
import { helpers } from 'cracked-up/util';
import { PRESET_TEXTS } from 'client-v2/help/presets-text';
import { STARTER_TEXTS } from 'client-v2/help/starters-text';
import { TOUR_STEP_TEXTS } from 'client-v2/help/tour-text';
import { WELCOME_TEXT } from 'client-v2/help/welcome-text';
import {
  REFERENCE_BASICS,
  REFERENCE_FUNCTIONS,
  REFERENCE_NODES,
  REFERENCE_OPTIONS,
  REFERENCE_SECTION_IDS,
  REFERENCE_TUNING,
} from 'client-v2/help/reference-data';

module('Unit | Script reference', function () {
  test('every function the scripts can call has an entry, and every entry is a function they can call', function (assert) {
    const entries = REFERENCE_FUNCTIONS.map((entry) => entry.name);
    assert.deepEqual(
      CONTROL_NAMES.filter((name) => !entries.includes(name)),
      [],
      'no function without an entry',
    );
    assert.deepEqual(
      entries.filter((name) => !CONTROL_NAMES.includes(name)),
      [],
      'no entry without a function',
    );
    assert.strictEqual(new Set(entries).size, entries.length, 'no repeats');
  });

  test('every example is two to four lines (the basics, a template’s worth) and is valid script', function (assert) {
    for (const entry of [
      ...REFERENCE_FUNCTIONS,
      ...REFERENCE_TUNING,
      ...REFERENCE_NODES,
      REFERENCE_BASICS,
    ]) {
      const lines = entry.example.split('\n').length;
      const max = entry === REFERENCE_BASICS ? 8 : 4;
      assert.true(lines <= max, `${entry.name}: ${lines} lines`);
      assert.notStrictEqual(entry.summary, '', `${entry.name} has a summary`);
      assert.notStrictEqual(
        entry.signature,
        '',
        `${entry.name} has a signature`,
      );
      // (a script is compiled, not run: a syntax error would throw here)
      assert.strictEqual(
        typeof compile(entry.example, true),
        'function',
        entry.name,
      );
    }
  });

  test('every entry is in exactly one section, every section has a label and something in it', function (assert) {
    const ids: readonly string[] = REFERENCE_SECTION_IDS;
    for (const entry of [
      ...REFERENCE_FUNCTIONS,
      ...REFERENCE_TUNING,
      ...REFERENCE_NODES,
      REFERENCE_BASICS,
    ]) {
      assert.true(
        ids.includes(entry.section),
        `${entry.name}: ${entry.section}`,
      );
    }
    assert.strictEqual(
      new Set(ids).size,
      ids.length,
      'sections are not repeated',
    );
    for (const id of REFERENCE_SECTION_IDS) {
      assert.notStrictEqual(
        REFERENCE_TEXT.sections[id],
        '',
        `${id} has a label`,
      );
      const count =
        id === 'options'
          ? REFERENCE_OPTIONS.length
          : [
              ...REFERENCE_FUNCTIONS,
              ...REFERENCE_TUNING,
              ...REFERENCE_NODES,
              REFERENCE_BASICS,
            ].filter((entry) => entry.section === id).length;
      assert.true(count > 0, `${id} has content`);
    }
    assert.deepEqual(
      REFERENCE_FUNCTIONS.filter((e) => e.section === 'controls').map(
        (e) => e.name,
      ),
      ['slider', 'knob', 'toggle', 'select', 'controls'],
    );
    assert.deepEqual(
      REFERENCE_FUNCTIONS.filter((e) => e.section === 'editors').map(
        (e) => e.name,
      ),
      ['stepGrid', 'waveform', 'synth'],
    );
    assert.deepEqual(
      REFERENCE_FUNCTIONS.filter((e) => e.section === 'sounds').map(
        (e) => e.name,
      ),
      ['sounds'],
    );
  });
  test('the tuning entries are helpers the scripts have, and their examples run', function (assert) {
    const have = Object.keys(helpers);
    for (const entry of REFERENCE_TUNING) {
      assert.strictEqual(entry.section, 'tuning', entry.name);
      assert.true(have.includes(entry.name), `${entry.name} is in scope`);
      // (a chain of nodes is a stand-in that takes any call: the helpers themselves run for real)
      const anything: unknown = new Proxy(function () {}, {
        get: () => anything,
        apply: () => anything,
      });
      const controls = Object.fromEntries(
        CONTROL_NAMES.map((n) => [n, () => anything]),
      );
      assert.strictEqual(
        compile(entry.example, true)(anything as never, controls),
        undefined,
        `${entry.name}: the example runs`,
      );
    }
    const speed = helpers['speedBetween'] as (a: string, b: string) => number;
    assert.strictEqual(speed('c3', 'c4'), 2, 'an octave is double speed');
  });

  test('no help text uses the old names of a bus’s calls', function (assert) {
    const texts: string[] = [
      ...REFERENCE_FUNCTIONS,
      ...REFERENCE_TUNING,
      ...REFERENCE_NODES,
      REFERENCE_BASICS,
    ].flatMap((e) => [e.summary, e.example, e.signature]);
    texts.push(WELCOME_TEXT.about);
    for (const t of Object.values(TOUR_STEP_TEXTS)) texts.push(t.body);
    for (const t of Object.values(STARTER_TEXTS)) texts.push(t.description);
    for (const t of Object.values(PRESET_TEXTS)) texts.push(t.description);
    for (const text of texts) {
      assert.false(
        /bus\([^)]*\)\.chain\(|\.to\(null\)/.test(text),
        text.slice(0, 40),
      );
    }
  });

  test('the poll and fades examples run in a project, and say the 30 ms floor', async function (assert) {
    assert.deepEqual(
      REFERENCE_NODES.map((entry) => entry.name),
      ['poll', 'fades'],
    );
    const poll = REFERENCE_NODES[0]!;
    assert.true(poll.summary.includes(`${POLL_MIN_INTERVAL_MS} ms`));
    for (const entry of REFERENCE_NODES) {
      const doc: ProjectDocument = {
        ...arrayDefaultProject(),
        tracks: [
          {
            id: 't-1',
            name: 'one',
            script: entry.example,
            level: 1,
            pan: 0,
            values: emptyValues(),
          },
        ],
      };
      const h = await startProject(doc, 1);
      assert.strictEqual(h.runner.error('t-1'), null, entry.name);
      assert.deepEqual(h.runner.warnings('t-1'), [], entry.name);
      await h.render();
      assert.strictEqual(h.runner.error('t-1'), null, `${entry.name} renders`);
    }
  });
});

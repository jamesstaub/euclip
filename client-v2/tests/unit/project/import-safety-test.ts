/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return */
import { module, test } from 'qunit';
import { strToU8, zipSync } from 'fflate';
import { GRID_LENGTH_MAX, GRID_SWING_MAX } from 'client-v2/controls/script-api';
import { GLIDE_MAX } from 'client-v2/controls/modes';
import { LEVEL } from 'client-v2/controls/strip';
import { defaultProject } from 'client-v2/project/default-project';
import {
  EUCLIP_FILE_VERSION,
  buildExport,
  isAudioFile,
  parseEuclipFile,
} from 'client-v2/project/file';
import {
  BPM_MAX,
  BPM_MIN,
  GLIDE_LIMIT,
  GRID_LENGTH_LIMIT,
  GRID_SWING_LIMIT,
  LEVEL_MAX,
  MAX_SCRIPT_CHARS,
  MAX_SLICES,
  MAX_STEPS,
  MAX_TRACKS,
} from 'client-v2/project/limits';
import { PRESETS } from 'client-v2/project/presets';
import { readProject, migrateProject } from 'client-v2/project/schema';
import {
  isSafeFileKey,
  isSafeLibraryPath,
  isSafeSoundUrl,
} from 'client-v2/project/sources';
import { STARTERS } from 'client-v2/project/starters';
import { MemoryFiles } from 'client-v2/project/storage';
import { startProject } from 'client-v2/tests/helpers/runner';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A document as a file would hold it: plain JSON, so nothing in it is shared with the app. */
const plain = (value: unknown): Json =>
  JSON.parse(JSON.stringify(value)) as Json;

const BAD_URLS = [
  'http://evil.example/kick.wav',
  'https://evil.example/kick.wav',
  'HTTPS://evil.example/kick.wav',
  '//evil.example/kick.wav',
  '/\\evil.example/kick.wav',
  'javascript:alert(1)',
  'data:audio/wav;base64,AAAA',
  'blob:https://evil.example/1234',
  'blob:null/1234',
  '../kick.wav',
  '/samples/../secret.wav',
  '/samples/%2e%2e/secret.wav',
  '/%2e%2e/secret.wav',
  '/samples\\..\\kick.wav',
  '/samples/kick.wav#frag',
  '/samples/sub/kick.wav',
  '/other/kick.wav',
  'samples/kick.wav',
  '/samples/kick.html',
  '',
  ' /samples/kick.wav',
  '/samples/kick.wav\n',
];

/** Fetch is watched, and everything it is asked for is kept. */
async function watching<T>(
  run: (asked: string[]) => Promise<T>,
): Promise<{ result: T; asked: string[] }> {
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    asked.push(
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
    );
    return real(input, init);
  };
  try {
    return { result: await run(asked), asked };
  } finally {
    globalThis.fetch = real;
  }
}

module('Unit | Import: what a document may hold', function () {
  test('the sound sources the app makes are all allowed', function (assert) {
    const doc = defaultProject();
    for (const source of Object.values(doc.samples)) {
      assert.true(isSafeSoundUrl(source.url), String(source.url));
    }
    assert.true(isSafeSoundUrl('/samples/cowbell.mp3'));
    assert.true(isSafeLibraryPath('/Boss DR110/110KIK.mp3'));
    assert.true(isSafeLibraryPath('/kick.wav'));
    assert.true(isSafeLibraryPath('/A & B/#1 kick (v2).mp3'));
    assert.true(isSafeFileKey('f-0b0e8e9a-1234-4cde-8abc-00ff00ff00ff'));
    assert.true(isSafeFileKey('f-mine'));
  });

  test('a hostile sound URL is left out of the pool, with a message, and the rest of the project stays', function (assert) {
    for (const url of BAD_URLS) {
      const doc = plain(defaultProject());
      doc['samples']['evil'] = { url };
      const read = readProject(doc);
      assert.ok(read, `${JSON.stringify(url)}: the project opens`);
      assert.false(
        'evil' in read!.doc.samples,
        `${JSON.stringify(url)} is out`,
      );
      assert.strictEqual(read!.doc.samples['kick']?.url, '/samples/kick.wav');
      assert.true(
        read!.notes.some((note) => note.includes('"evil"')),
        'and the person is told',
      );
    }
  });

  test('a hostile library path or file key is left out too', function (assert) {
    const library = [
      '../x.mp3',
      '/a/../x.mp3',
      '/a/./x.mp3',
      '//evil.example/x.mp3',
      'x.mp3',
      '/a\\b.mp3',
      'https://evil.example/x.mp3',
      '/a//b.mp3',
      `/${'a'.repeat(600)}`,
    ];
    for (const path of library) {
      const doc = plain(defaultProject());
      doc['samples']['evil'] = { library: path };
      assert.false(
        'evil' in readProject(doc)!.doc.samples,
        `library ${path.slice(0, 20)}`,
      );
    }
    for (const file of [
      '../x',
      'a/b',
      'https://x',
      '',
      'f x',
      5,
      'a'.repeat(99),
    ]) {
      const doc = plain(defaultProject());
      doc['samples']['evil'] = { file };
      assert.false('evil' in readProject(doc)!.doc.samples, `file ${file}`);
    }
    const doc = plain(defaultProject());
    doc['samples']['evil'] = 'https://evil.example/x.wav';
    assert.false('evil' in readProject(doc)!.doc.samples, 'not even a record');
  });

  test('a hostile file reaches no network request, whether or not the schema has seen it', async function (assert) {
    const doc = defaultProject();
    for (const [index, url] of BAD_URLS.entries()) {
      doc.samples[`evil${index}`] = { url };
    }
    doc.samples['evil_lib'] = { library: '../../secret' };
    const libraryAsked: string[] = [];
    // (the runner is given the document as it is: the guard at the fetch site is the one under test)
    const { asked } = await watching(async () => {
      await startProject(doc, 1, [], {}, new Map(), {
        libraryUrl: (path) => {
          libraryAsked.push(path);
          return `/samples${path}`;
        },
      });
    });
    assert.deepEqual(
      asked.filter((url) => !url.includes('/samples/')),
      [],
      'nothing but the app’s own sounds is asked for',
    );
    assert.false(
      asked.some((url) => url.includes('evil') || url.includes('secret')),
    );
    assert.deepEqual(
      libraryAsked,
      [],
      'the library is not asked for a bad path',
    );
  });

  test('a hostile .euclip file imports with the sound left out and nothing fetched', async function (assert) {
    const project = plain(defaultProject());
    project['samples']['evil'] = { url: 'https://evil.example/x.wav' };
    const file = zipSync({
      'project.json': strToU8(
        JSON.stringify({
          format: 'euclip-project',
          version: EUCLIP_FILE_VERSION,
          project,
          sounds: [],
        }),
      ),
    });
    const { result, asked } = await watching(() =>
      Promise.resolve(parseEuclipFile(file)),
    );
    assert.false('evil' in result.doc.samples);
    assert.strictEqual(result.notes.length, 1);
    assert.deepEqual(asked, []);
  });

  module('embedded sounds', function () {
    const withSounds = (sounds: unknown[], bytes: Record<string, Uint8Array>) =>
      zipSync({
        'project.json': strToU8(
          JSON.stringify({
            format: 'euclip-project',
            version: EUCLIP_FILE_VERSION,
            project: {
              ...plain(defaultProject()),
              samples: Object.fromEntries(
                sounds.map((sound, index) => [
                  `s${index}`,
                  { file: (sound as { id: string }).id },
                ]),
              ),
            },
            sounds,
          }),
        ),
        ...Object.fromEntries(
          Object.entries(bytes).map(([name, data]) => [
            name,
            [data, { level: 0 }],
          ]),
        ),
      });

    test('a file that is not audio is skipped, with its pool entry, and the audio next to it is kept', function (assert) {
      const data = new Uint8Array([1, 2, 3]);
      const file = withSounds(
        [
          { id: 'a', name: 'ok.wav', type: 'audio/wav', path: 'sounds/a.wav' },
          {
            id: 'b',
            name: 'page.html',
            type: 'text/html',
            path: 'sounds/b.html',
          },
          {
            id: 'c',
            name: 'run.wav',
            type: 'application/x-msdownload',
            path: 'sounds/c.wav',
          },
          { id: 'd', name: 'x.exe', type: 'audio/wav', path: 'sounds/d.exe' },
          {
            id: 'e',
            name: 'x.svg',
            type: 'image/svg+xml',
            path: 'sounds/e.svg',
          },
        ],
        {
          'sounds/a.wav': data,
          'sounds/b.html': data,
          'sounds/c.wav': data,
          'sounds/d.exe': data,
          'sounds/e.svg': data,
        },
      );
      const read = parseEuclipFile(file);
      assert.deepEqual(
        read.sounds.map((sound) => sound.id),
        ['a'],
      );
      assert.deepEqual(Object.keys(read.doc.samples), ['s0']);
      assert.strictEqual(read.notes.length, 4);
      assert.true(read.notes[0]!.includes('page.html'));
    });

    test('what is an audio file', function (assert) {
      assert.true(isAudioFile('kick.WAV', 'audio/wav'));
      assert.true(isAudioFile('kick.mp3', 'audio/mpeg'));
      assert.true(isAudioFile('kick.ogg', 'audio/ogg; codecs=vorbis'));
      assert.true(isAudioFile('kick.flac', ''), 'a browser gave no type');
      assert.false(isAudioFile('kick', 'audio/wav'));
      assert.false(isAudioFile('kick.wav', 'text/html'));
      assert.false(isAudioFile('kick.html', ''));
      assert.false(isAudioFile('.wav', 'audio/wav'));
    });
  });

  module('numbers and sizes', function () {
    test('extreme numbers are brought into range', function (assert) {
      const doc = plain(defaultProject());
      doc['bpm'] = 1e-300;
      doc['tracks'][0].level = 1e9;
      doc['tracks'][0].pan = -50;
      doc['tracks'][0].values.controls['stepGrid › hits'] = {
        value: [1, 0, 1e30, -1e30],
        options: { swing: 9, length: 1e9, glide: 1e9, step: 'x'.repeat(999) },
      };
      let read = readProject(doc)!;
      assert.strictEqual(read.doc.bpm, BPM_MIN);
      assert.strictEqual(read.doc.tracks[0]!.level, LEVEL_MAX);
      assert.strictEqual(read.doc.tracks[0]!.pan, -1);
      const state = read.doc.tracks[0]!.values.controls['stepGrid › hits']!;
      assert.deepEqual(state.value, [1, 0, 1e6, -1e6]);
      assert.strictEqual(state.options?.swing, GRID_SWING_LIMIT);
      assert.strictEqual(state.options?.length, GRID_LENGTH_LIMIT);
      assert.strictEqual(state.options?.glide, GLIDE_LIMIT);
      assert.strictEqual(state.options?.step?.length, 200);
      assert.true(read.notes.length > 0, 'and it is said');

      doc['bpm'] = 1e9;
      read = readProject(doc)!;
      assert.strictEqual(read.doc.bpm, BPM_MAX);
    });

    test('NaN and Infinity are not a document', function (assert) {
      for (const field of ['bpm']) {
        for (const bad of [NaN, Infinity, -Infinity, null, '120']) {
          const doc = plain(defaultProject());
          doc[field] = bad;
          assert.strictEqual(migrateProject(doc), null, `${field} ${bad}`);
        }
      }
      for (const field of ['level', 'pan']) {
        for (const bad of [NaN, Infinity, null]) {
          const doc = plain(defaultProject());
          doc['tracks'][0][field] = bad;
          assert.strictEqual(migrateProject(doc), null, `${field} ${bad}`);
        }
      }
      // (JSON has none of them: a file's NaN is `null`, and Infinity is 1e999, which parses to Infinity)
      const text = JSON.stringify(plain(defaultProject())).replace(
        /"bpm":\d+/,
        '"bpm":1e999',
      );
      assert.strictEqual(migrateProject(JSON.parse(text)), null);
    });

    test('long lists and texts are cut, and a document that is too big is refused', function (assert) {
      const doc = plain(defaultProject());
      doc['samples']['kick'].slices = Array.from({ length: 5000 }, (_, i) => i);
      doc['tracks'][0].values.controls['stepGrid › big'] = {
        value: new Array(100000).fill(1),
        options: { stepValues: new Array(100000).fill(0.5) },
      };
      doc['name'] = 'n'.repeat(10000);
      doc['tracks'][0].name = 'n'.repeat(10000);
      const read = readProject(doc)!;
      assert.strictEqual(read.doc.samples['kick']!.slices!.length, MAX_SLICES);
      const big = read.doc.tracks[0]!.values.controls['stepGrid › big']!;
      assert.strictEqual((big.value as number[]).length, MAX_STEPS);
      assert.strictEqual(big.options!.stepValues!.length, MAX_STEPS);
      assert.strictEqual(read.doc.name.length, 80);
      assert.strictEqual(read.doc.tracks[0]!.name.length, 80);

      const tooMany = plain(defaultProject());
      const track = tooMany['tracks'][0];
      tooMany['tracks'] = Array.from({ length: MAX_TRACKS + 1 }, (_, i) => ({
        ...track,
        id: `t-${i}`,
      }));
      assert.strictEqual(migrateProject(tooMany), null, 'tracks');

      const script = plain(defaultProject());
      script['script'] = 'x'.repeat(MAX_SCRIPT_CHARS + 1);
      assert.strictEqual(migrateProject(script), null, 'script');

      const samples = plain(defaultProject());
      samples['samples'] = Object.fromEntries(
        Array.from({ length: 10000 }, (_, i) => [
          `s${i}`,
          { url: '/samples/kick.wav' },
        ]),
      );
      assert.strictEqual(migrateProject(samples), null, 'samples');

      const snaps = plain(defaultProject());
      snaps['snapshots'] = Array.from({ length: 10000 }, (_, i) => ({
        id: `snap_${i}`,
        name: 'x',
        scope: 'project',
        createdAt: '2026-01-01',
        values: {},
      }));
      assert.strictEqual(migrateProject(snaps), null, 'snapshots');

      const sections = plain(defaultProject());
      sections['arrangement'].sections = Array.from(
        { length: 10000 },
        (_, i) => ({
          id: `sec_${i}`,
          snapshotId: 'snap_1',
          bars: 4,
        }),
      );
      assert.strictEqual(migrateProject(sections), null, 'sections');

      const bars = plain(defaultProject());
      bars['arrangement'].sections = [
        { id: 'sec_1', snapshotId: 'a', bars: 1e9 },
      ];
      assert.strictEqual(migrateProject(bars), null, 'bars');
    });

    test('the limits are the app’s own ranges', function (assert) {
      assert.strictEqual(GRID_LENGTH_LIMIT, GRID_LENGTH_MAX);
      assert.strictEqual(GRID_SWING_LIMIT, GRID_SWING_MAX);
      assert.strictEqual(GLIDE_LIMIT, GLIDE_MAX);
      assert.strictEqual(LEVEL_MAX, LEVEL.toValue(1));
    });

    test('a snapshot is held to the same ranges', function (assert) {
      const doc = plain(defaultProject());
      doc['snapshots'] = [
        {
          id: 'snap_1',
          name: 'a',
          scope: 'project',
          createdAt: '2026-01-01',
          values: {
            t: {
              level: 99,
              pan: -99,
              grid: { x: { length: 9999, swing: 9 } },
              patterns: { x: new Array(99999).fill(1) },
              controls: { f: 1e12 },
            },
          },
        },
      ];
      const snap = readProject(doc)!.doc.snapshots[0]!.values['t']!;
      assert.strictEqual(snap.level, LEVEL_MAX);
      assert.strictEqual(snap.pan, -1);
      assert.strictEqual(snap.grid!['x']!.length, GRID_LENGTH_LIMIT);
      assert.strictEqual(snap.grid!['x']!.swing, GRID_SWING_LIMIT);
      assert.strictEqual(snap.patterns!['x']!.length, MAX_STEPS);
      assert.strictEqual(snap.controls!['f'], 1e6);
    });
  });

  module('keys and ids', function () {
    test('prototype-pollution keys anywhere make the file not a project, and pollute nothing', function (assert) {
      const base = JSON.stringify(plain(defaultProject()));
      const attempts = [
        base.replace(
          '"samples":{',
          '"samples":{"__proto__":{"url":"/samples/kick.wav"},',
        ),
        base.replace('"controls":{}', '"controls":{"__proto__":{"value":1}}'),
        base.replace(
          '"controls":{}',
          '"controls":{"a":{"options":{"generator":{"constructor":{"prototype":{"polluted":1}}}}}}',
        ),
        base.replace(
          '"midiMappings":[]',
          '"midiMappings":[],"__proto__":{"polluted":1}',
        ),
      ];
      for (const text of attempts) {
        assert.notStrictEqual(text, base, 'the attempt changed the text');
        assert.strictEqual(migrateProject(JSON.parse(text)), null);
      }
      assert.strictEqual(
        ({} as Record<string, unknown>)['polluted'],
        undefined,
        'Object.prototype is as it was',
      );
    });

    test('an id that is not plain is refused', function (assert) {
      for (const id of [
        '__proto__',
        '"><img src=x>',
        "a'b",
        'a b',
        '',
        'x'.repeat(65),
        'a]b',
      ]) {
        const doc = plain(defaultProject());
        doc['tracks'][0].id = id;
        assert.strictEqual(migrateProject(doc), null, JSON.stringify(id));
      }
      const dupes = plain(defaultProject());
      dupes['tracks'] = [dupes['tracks'][0], dupes['tracks'][0]];
      assert.strictEqual(migrateProject(dupes), null, 'two tracks with one id');
    });
  });

  module('round trip', function () {
    async function roundTrip(
      assert: Assert,
      doc: ReturnType<typeof defaultProject>,
      label: string,
    ): Promise<void> {
      const bytes = await buildExport(doc, new MemoryFiles());
      const read = parseEuclipFile(bytes);
      assert.deepEqual(read.doc, doc, `${label} comes back as it went`);
      assert.deepEqual(
        read.notes,
        [],
        `${label}: nothing was changed or left out`,
      );
    }

    test('the default project', async function (assert) {
      await roundTrip(assert, defaultProject(), 'default');
    });

    for (const starter of STARTERS) {
      test(`starter ${starter.id}`, async function (assert) {
        await roundTrip(assert, starter.build(), starter.id);
      });
    }

    for (const preset of PRESETS) {
      test(`preset ${preset.id}`, async function (assert) {
        const base = defaultProject();
        await roundTrip(
          assert,
          { ...base, tracks: [...base.tracks, preset.build('Preset')] },
          preset.id,
        );
      });
    }
  });
});

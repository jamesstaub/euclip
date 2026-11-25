import { module, test } from 'qunit';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { defaultProject } from 'client-v2/project/default-project';
import {
  EUCLIP_FILE_VERSION,
  ImportError,
  MAX_ENTRIES,
  buildExport,
  isZip,
  parseEuclipFile,
  safeEntryName,
} from 'client-v2/project/file';
import { MAX_FILE_BYTES } from 'client-v2/project/pool';
import { MemoryFiles } from 'client-v2/project/storage';

const SOUND = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

async function projectWithSound() {
  const files = new MemoryFiles();
  await files.put('f-mine', {
    bytes: SOUND.buffer,
    name: 'My Snap.WAV',
    type: 'audio/wav',
  });
  const doc = defaultProject();
  doc.samples['snap'] = { file: 'f-mine', label: 'My Snap.WAV' };
  return { doc, files };
}

const manifest = (sounds: unknown[] = [], version = EUCLIP_FILE_VERSION) => ({
  format: 'euclip-project',
  version,
  project: defaultProject(),
  sounds,
});

/** An archive of entries: bytes are stored as they are, anything else is JSON. */
const archive = (entries: Record<string, unknown>): Uint8Array =>
  zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([name, value]) => [
        name,
        value instanceof Uint8Array
          ? [value, { level: 0 }]
          : strToU8(JSON.stringify(value)),
      ]),
    ),
  );

function refusal(input: Uint8Array | string): string {
  try {
    parseEuclipFile(input);
  } catch (error) {
    if (!(error instanceof ImportError)) throw error;
    return error.message;
  }
  return '';
}

/** Rewrites the uncompressed size a zip declares, in its local header and its central directory. */
function lieAboutSize(zip: Uint8Array, name: string, size: number): Uint8Array {
  const out = zip.slice();
  const view = new DataView(out.buffer);
  const text = new TextDecoder();
  for (let at = 0; at < out.length - 46; at++) {
    const signature = view.getUint32(at, true);
    const local = signature === 0x04034b50;
    if (!local && signature !== 0x02014b50) continue;
    const nameAt = at + (local ? 30 : 46);
    const nameLength = view.getUint16(at + (local ? 26 : 28), true);
    if (text.decode(out.subarray(nameAt, nameAt + nameLength)) !== name)
      continue;
    view.setUint32(at + (local ? 22 : 24), size, true);
  }
  return out;
}

module('Unit | Project | the .euclip zip', function () {
  test('a project round-trips without sounds', async function (assert) {
    const doc = defaultProject();
    const bytes = await buildExport(doc, new MemoryFiles());
    assert.true(isZip(bytes));
    assert.deepEqual(Object.keys(unzipSync(bytes)), ['project.json']);
    const back = parseEuclipFile(bytes);
    assert.deepEqual(back.doc, doc);
    assert.deepEqual(back.sounds, []);
  });

  test('a project round-trips with its sounds as raw entries', async function (assert) {
    const { doc, files } = await projectWithSound();
    const bytes = await buildExport(doc, files);
    const entries = unzipSync(bytes);
    assert.deepEqual(Object.keys(entries).sort(), [
      'project.json',
      'sounds/f-mine.wav',
    ]);
    assert.deepEqual(entries['sounds/f-mine.wav'], SOUND, 'raw, not base64');
    const back = parseEuclipFile(bytes);
    assert.strictEqual(back.sounds.length, 1);
    assert.strictEqual(back.sounds[0]!.id, 'f-mine');
    assert.strictEqual(
      back.sounds[0]!.name,
      'My Snap.WAV',
      'the display name is in project.json',
    );
    assert.strictEqual(back.sounds[0]!.type, 'audio/wav');
    assert.deepEqual(new Uint8Array(back.sounds[0]!.bytes), SOUND);
  });

  test('entry names are safe and unique', async function (assert) {
    const files = new MemoryFiles();
    const doc = defaultProject();
    for (const [id, name] of [
      ['../evil/id', 'a.wav'],
      ['f-a', 'a.wav'],
      ['f/a', 'b.wav'],
      ['f-c', 'no extension'],
    ] as const) {
      await files.put(id, {
        bytes: SOUND.buffer,
        name,
        type: '',
      });
      doc.samples[id] = { file: id, label: name };
    }
    const names = Object.keys(unzipSync(await buildExport(doc, files)));
    assert.strictEqual(new Set(names).size, names.length);
    for (const name of names) assert.true(safeEntryName(name), name);
    assert.strictEqual(names.length, 5);
  });

  test('the old JSON file still imports, found by its content', function (assert) {
    const text = JSON.stringify(
      manifest(
        [
          {
            id: 'f-old',
            name: 'k.wav',
            type: 'audio/wav',
            size: 8,
            added: 3,
            data: btoa('abcdefgh'),
          },
        ],
        1,
      ),
    );
    const back = parseEuclipFile(text);
    assert.strictEqual(back.sounds[0]!.name, 'k.wav');
    assert.strictEqual(
      new TextDecoder().decode(back.sounds[0]!.bytes),
      'abcdefgh',
    );
    const asBytes = new TextEncoder().encode(text);
    assert.false(isZip(asBytes));
    assert.strictEqual(parseEuclipFile(asBytes).sounds.length, 1);
  });

  test('a file that is not ours is refused', function (assert) {
    const notOurs = 'This is not a Euclip project file.';
    assert.strictEqual(refusal('not json'), notOurs);
    assert.strictEqual(refusal(new Uint8Array([0xff, 0xfe, 0, 1])), notOurs);
    assert.true(
      refusal(JSON.stringify(manifest([], 3))).includes('newer Euclip'),
    );
    assert.true(
      refusal(archive({ 'project.json': manifest([], 3) })).includes(
        'newer Euclip',
      ),
    );
    assert.strictEqual(refusal(archive({ 'other.txt': SOUND })), notOurs);
    assert.strictEqual(
      refusal(archive({ 'project.json': { format: 'x' } })),
      notOurs,
    );
    assert.strictEqual(
      refusal(archive({ 'project.json': strToU8('{nope') })),
      notOurs,
    );
    assert.true(
      refusal(
        archive({ 'project.json': { ...manifest(), project: { name: 1 } } }),
      ).includes('not one this version'),
    );
    assert.true(
      refusal(JSON.stringify(manifest([], 2))).includes('damaged'),
      'version 2 is an archive',
    );
    assert.true(
      refusal(archive({ 'project.json': manifest([], 1) })).includes('damaged'),
      'version 1 is JSON',
    );
  });

  test('a damaged archive is an ImportError, never another exception', async function (assert) {
    const { doc, files } = await projectWithSound();
    const good = await buildExport(doc, files);
    const damaged = 'This Euclip file is damaged.';
    assert.strictEqual(refusal(good.slice(0, 20)), damaged);
    assert.strictEqual(refusal(good.slice(0, good.length - 30)), damaged);
    assert.strictEqual(
      refusal(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2])),
      damaged,
    );
    const flipped = good.slice();
    for (let at = 40; at < 80; at++) flipped[at] = (flipped[at] ?? 0) ^ 0xff;
    refusal(flipped);
    assert.true(true, 'a corrupted body gave an ImportError or imported');
  });

  test('unsafe entry names are refused', function (assert) {
    for (const name of [
      '/abs.wav',
      '../up.wav',
      'sounds/../../x',
      'sounds\\x.wav',
      'a/./b',
      'C:/x.wav',
    ]) {
      const bytes = archive({ 'project.json': manifest(), [name]: SOUND });
      assert.strictEqual(refusal(bytes), 'This Euclip file is damaged.', name);
    }
    const listed = [{ id: 'a', name: 'a', path: '../x' }];
    assert.true(
      refusal(
        archive({ 'project.json': manifest(listed), 'sounds/x': SOUND }),
      ).includes('damaged'),
      'and so is a path in project.json',
    );
    assert.false(safeEntryName(''));
    assert.true(safeEntryName('sounds/'));
  });

  test('entries project.json does not name are ignored, and unknown ones do not fail the import', function (assert) {
    const listed = [{ id: 'a', name: 'a.wav', path: 'sounds/a.wav' }];
    const back = parseEuclipFile(
      archive({
        'project.json': manifest(listed),
        'sounds/a.wav': SOUND,
        'sounds/unlisted.wav': SOUND,
        'images/cover.png': SOUND,
        'notes.txt': SOUND,
      }),
    );
    assert.strictEqual(back.sounds.length, 1);
    assert.deepEqual(new Uint8Array(back.sounds[0]!.bytes), SOUND);
  });

  test('a listed sound that is not in the archive is refused', function (assert) {
    const listed = [{ id: 'a', name: 'a.wav', path: 'sounds/a.wav' }];
    assert.true(
      refusal(archive({ 'project.json': manifest(listed) })).includes(
        'missing',
      ),
    );
  });

  test('too many entries are refused', function (assert) {
    const entries: Record<string, Uint8Array> = {};
    for (let n = 0; n <= MAX_ENTRIES; n++)
      entries[`extra/${n}`] = new Uint8Array(1);
    assert.true(
      refusal(archive({ 'project.json': manifest(), ...entries })).includes(
        'more than',
      ),
    );
  });

  test('sizes are checked from the declared sizes, before anything is inflated', function (assert) {
    const listed = [{ id: 'a', name: 'big.wav', path: 'sounds/big.wav' }];
    const claimed = lieAboutSize(
      archive({ 'project.json': manifest(listed), 'sounds/big.wav': SOUND }),
      'sounds/big.wav',
      MAX_FILE_BYTES + 1,
    );
    assert.true(refusal(claimed).includes('too big'), 'one sound too big');

    const together = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({
      id: `s${n}`,
      name: `s${n}.wav`,
      path: `sounds/s${n}.wav`,
    }));
    let bytes = archive({
      'project.json': manifest(together),
      ...Object.fromEntries(together.map((s) => [s.path, SOUND])),
    });
    for (const sound of together)
      bytes = lieAboutSize(bytes, sound.path, MAX_FILE_BYTES);
    assert.true(refusal(bytes).includes('together'), 'over the total');

    const manifestClaim = lieAboutSize(
      archive({ 'project.json': manifest() }),
      'project.json',
      64 * 1024 * 1024,
    );
    assert.true(refusal(manifestClaim).includes('too big'));
  });

  test('an entry that holds more than it declared is refused', function (assert) {
    const listed = [{ id: 'a', name: 'a.wav', path: 'sounds/a.wav' }];
    const bytes = zipSync({
      'project.json': strToU8(JSON.stringify(manifest(listed))),
      'sounds/a.wav': [new Uint8Array(100_000), { level: 9 }],
    });
    // inflation is into a buffer of the declared size: it never grows past it
    let kept = 0;
    try {
      kept = parseEuclipFile(lieAboutSize(bytes, 'sounds/a.wav', 10)).sounds[0]!
        .bytes.byteLength;
    } catch (error) {
      assert.true(error instanceof ImportError);
    }
    assert.true(kept <= 10, 'declared 10, holds 100000');
    assert.notStrictEqual(
      refusal(lieAboutSize(bytes, 'sounds/a.wav', 200_000)),
      '',
      'declared more than it holds',
    );
  });
});

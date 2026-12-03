/**
 * The `.euclip` file: one project to take to another machine, and the way back in. Pure apart from the
 * file storage it is given.
 *
 * Version 2 is a zip archive:
 *
 * ```
 * project.json        { "format": "euclip-project", "version": 2, "project": { …the document… },
 *                       "sounds": [{ "id": "f-…", "name": "kick.wav", "type": "audio/wav", "size": 123,
 *                                    "added": 0, "path": "sounds/f-….wav" }] }
 * sounds/f-….wav      the bytes, as they are (stored, not deflated: audio is compressed already)
 * ```
 *
 * `sounds` are the person's own files the project uses (a pool entry with `file`). Library sounds and
 * built-ins stay references in the document. Other entries may come later (images, say): an entry no
 * `project.json` field names is ignored. Version 1, the one JSON file with the sounds in base64, is
 * still read; the two are told apart by the zip signature, never by the file's name.
 *
 * A file is somebody else's: every size and name is checked before anything is inflated (see
 * `readArchive`). An imported file is stored, and opened, like any project. Nothing here runs it.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { MAX_FILE_BYTES, newFileId } from 'client-v2/project/pool';
import { IMPORT_TEXT } from 'client-v2/project/import-text';
import { MAX_LABEL_CHARS } from 'client-v2/project/limits';
import { readProject, type ProjectDocument } from 'client-v2/project/schema';
import type { FileStorage } from 'client-v2/project/storage';

export const EUCLIP_FORMAT = 'euclip-project';
/** The newest file version this build writes and reads. */
export const EUCLIP_FILE_VERSION = 2;
/** The version that was one JSON file with base64 sounds. Still read. */
export const EUCLIP_JSON_VERSION = 1;
export const EUCLIP_EXTENSION = '.euclip';
export const MANIFEST_PATH = 'project.json';
export const SOUNDS_DIR = 'sounds/';
/** The most entries an archive may have (the manifest, the sounds, and room for other assets). */
export const MAX_ENTRIES = 1000;
/** The most the manifest may inflate to. */
export const MAX_MANIFEST_BYTES = 8 * 1024 * 1024;
/** The most all the entries that are read may inflate to, together. */
export const MAX_TOTAL_BYTES = 256 * 1024 * 1024;

/** The audio types an embedded sound may have, and the extensions its name may end in. */
export const SOUND_TYPES: readonly string[] = [
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/vnd.wave',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/opus',
  'audio/flac',
  'audio/x-flac',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/webm',
];
export const SOUND_EXTENSIONS: readonly string[] = [
  'wav',
  'mp3',
  'ogg',
  'oga',
  'opus',
  'flac',
  'm4a',
  'mp4',
  'aac',
  'webm',
];

/**
 * Whether a file of a project may be taken in as a sound: an audio type from the list and a name that
 * ends in an audio extension. A browser gives no type for some files it has no name for (`.flac` on some
 * systems), so a file made without one is judged by its extension alone.
 */
export function isAudioFile(name: string, type: string): boolean {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  if (!SOUND_EXTENSIONS.includes(ext)) return false;
  return (
    type === '' ||
    SOUND_TYPES.includes(type.toLowerCase().split(';')[0]!.trim())
  );
}

export interface EmbeddedSound {
  /** the key the document's pool entry names it by, in this file */
  id: string;
  name: string;
  type: string;
  size: number;
  added: number;
  bytes: ArrayBuffer;
}

export interface ParsedFile {
  doc: ProjectDocument;
  sounds: EmbeddedSound[];
  /** what was left out or brought into range, in words for the person */
  notes: string[];
}

/** A file that cannot be imported, with the reason in words for the person. */
export class ImportError extends Error {}

const NOT_OURS = 'This is not a Euclip project file.';
const DAMAGED_FILE = 'This Euclip file is damaged.';
const DAMAGED_SOUNDS = 'The sounds in this file are damaged.';

export function fromBase64(text: string): ArrayBuffer {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at);
  return bytes.buffer;
}

const toBuffer = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;

/** The name of an archive entry for a sound: from its key, with the extension its name had. */
function entryName(id: string, name: string, taken: Set<string>): string {
  const stem = id.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 64) || 'sound';
  const dot = name.lastIndexOf('.');
  const ext =
    dot > 0 && /^[A-Za-z0-9]{1,8}$/.test(name.slice(dot + 1))
      ? `.${name.slice(dot + 1).toLowerCase()}`
      : '';
  let path = `${SOUNDS_DIR}${stem}${ext}`;
  for (let n = 2; taken.has(path); n++)
    path = `${SOUNDS_DIR}${stem}-${n}${ext}`;
  taken.add(path);
  return path;
}

/**
 * The file for a project: a zip of the document and the bytes of the person's own sounds it uses.
 * (What is not yet written is in it: it is the open document.)
 */
export async function buildExport(
  doc: ProjectDocument,
  files: FileStorage,
): Promise<Uint8Array> {
  const listed: Array<{
    id: string;
    name: string;
    type: string;
    size: number;
    added: number;
    path: string;
  }> = [];
  const entries: Zippable = {};
  const seen = new Set<string>();
  const taken = new Set<string>([MANIFEST_PATH]);
  for (const source of Object.values(doc.samples)) {
    const id = source.file;
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    const stored = await files.get(id);
    // (bytes that are gone from this browser are not in the file either: the sound shows as missing there)
    if (!stored) continue;
    const path = entryName(id, stored.name, taken);
    const bytes = new Uint8Array(stored.bytes);
    listed.push({
      id,
      name: stored.name,
      type: stored.type,
      size: bytes.byteLength,
      added: stored.added ?? 0,
      path,
    });
    entries[path] = [bytes, { level: 0 }];
  }
  const manifest = {
    format: EUCLIP_FORMAT,
    version: EUCLIP_FILE_VERSION,
    project: JSON.parse(JSON.stringify(doc)) as ProjectDocument,
    sounds: listed,
  };
  entries[MANIFEST_PATH] = [strToU8(JSON.stringify(manifest)), { level: 6 }];
  return zipSync(entries);
}

/** What a download of the project is called. */
export function exportFileName(name: string): string {
  const stem = name
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/[^A-Za-z0-9._ -]+/g, '')
    .trim()
    .slice(0, 60);
  return `${stem === '' ? 'project' : stem}${EUCLIP_EXTENSION}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A zip starts with a local file header (`PK\x03\x04`), or is empty (`PK\x05\x06`). */
export function isZip(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6))
  );
}

/** An entry name that stays inside the archive: relative, forward slashes, no `.` or `..` steps. */
export function safeEntryName(name: string): boolean {
  if (name === '' || name.startsWith('/') || name.includes('\\')) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name) || /^[A-Za-z]:/.test(name))
    return false;
  const steps = name.split('/');
  // (a trailing slash is a folder entry: its last step is empty)
  if (steps[steps.length - 1] === '') steps.pop();
  return steps.every((step) => step !== '' && step !== '.' && step !== '..');
}

interface Manifest {
  doc: ProjectDocument;
  /** what the person is told about what was changed or left out of the file */
  notes: string[];
  /** each sound as the file lists it, with where its bytes are (a base64 string, or an entry path) */
  sounds: Array<Omit<EmbeddedSound, 'bytes'> & { where: string }>;
}

/** Checks the manifest's JSON the same way for both versions. `where` is `data` (v1) or `path` (v2). */
function readManifest(
  value: unknown,
  versions: { min: number; max: number },
  where: 'data' | 'path',
): Manifest {
  if (!isRecord(value) || value['format'] !== EUCLIP_FORMAT) {
    throw new ImportError(NOT_OURS);
  }
  const version = value['version'];
  if (
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 1
  ) {
    throw new ImportError('This Euclip file has no version this app knows.');
  }
  if (version > EUCLIP_FILE_VERSION) {
    throw new ImportError(
      `This file is version ${version}, made by a newer Euclip. This one reads up to version ${EUCLIP_FILE_VERSION}: update the app to open it.`,
    );
  }
  if (version < versions.min || version > versions.max) {
    throw new ImportError(DAMAGED_FILE);
  }
  const read = readProject(value['project']);
  if (!read) throw new ImportError(IMPORT_TEXT.notAProject);
  const { notes } = read;
  const { doc } = read;
  const listed = value['sounds'];
  if (listed !== undefined && !Array.isArray(listed)) {
    throw new ImportError(DAMAGED_SOUNDS);
  }
  const sounds: Manifest['sounds'] = [];
  for (const entry of (listed ?? []) as unknown[]) {
    if (
      !isRecord(entry) ||
      typeof entry['id'] !== 'string' ||
      typeof entry['name'] !== 'string' ||
      typeof entry[where] !== 'string'
    ) {
      throw new ImportError(DAMAGED_SOUNDS);
    }
    const name = entry['name'].slice(0, MAX_LABEL_CHARS);
    const type = typeof entry['type'] === 'string' ? entry['type'] : '';
    sounds.push({
      id: entry['id'],
      name,
      type,
      size: typeof entry['size'] === 'number' ? entry['size'] : 0,
      added: typeof entry['added'] === 'number' ? entry['added'] : 0,
      where: entry[where],
    });
  }
  return { doc, sounds, notes };
}

/**
 * The manifest without the sounds that are not audio (see `isAudioFile`), and without the pool entries
 * that named them: said in its notes. Done once each sound's place in the file has been checked.
 */
function leaveOutNonAudio(manifest: Manifest): Manifest {
  const sounds = manifest.sounds.filter((sound) =>
    isAudioFile(sound.name, sound.type),
  );
  if (sounds.length === manifest.sounds.length) return manifest;
  const kept = new Set(sounds.map((sound) => sound.id));
  const left = manifest.sounds.filter((sound) => !sounds.includes(sound));
  const samples = Object.fromEntries(
    Object.entries(manifest.doc.samples).filter(
      ([, source]) =>
        source.file === undefined ||
        kept.has(source.file) ||
        !left.some((sound) => sound.id === source.file),
    ),
  );
  return {
    doc: { ...manifest.doc, samples },
    sounds,
    notes: [
      ...manifest.notes,
      ...left.map((sound) => IMPORT_TEXT.fileNotAudio(sound.name)),
    ],
  };
}

const tooBig = (name: string): ImportError =>
  new ImportError(`The sound "${name}" in this file is too big.`);

/**
 * Reads a version 2 archive. Nothing is inflated before the central directory has been checked: the
 * number of entries, their names, and the sizes they declare. The manifest is inflated first, alone;
 * then only the sounds it names, each within the size a sound may be and all within one total. fflate
 * inflates into a buffer of the declared size, so an entry that holds more than it declared fails
 * rather than grows; the size that came out is compared to the declared one as well.
 */
function readArchive(bytes: Uint8Array): ParsedFile {
  try {
    const declared = new Map<string, number>();
    let count = 0;
    unzipSync(bytes, {
      filter: (file) => {
        if (++count > MAX_ENTRIES) {
          throw new ImportError(
            `This file has more than ${MAX_ENTRIES} parts, more than a Euclip project has.`,
          );
        }
        if (!safeEntryName(file.name) || declared.has(file.name)) {
          throw new ImportError(DAMAGED_FILE);
        }
        declared.set(file.name, file.originalSize);
        return false;
      },
    });
    const manifestSize = declared.get(MANIFEST_PATH);
    if (manifestSize === undefined) throw new ImportError(NOT_OURS);
    if (manifestSize > MAX_MANIFEST_BYTES) {
      throw new ImportError('The project in this file is too big.');
    }
    const inflated = (names: ReadonlySet<string>): Record<string, Uint8Array> =>
      unzipSync(bytes, { filter: (file) => names.has(file.name) });
    const manifestBytes = inflated(new Set([MANIFEST_PATH]))[MANIFEST_PATH];
    if (!manifestBytes || manifestBytes.length !== manifestSize) {
      throw new ImportError(DAMAGED_FILE);
    }
    let value: unknown;
    try {
      value = JSON.parse(strFromU8(manifestBytes));
    } catch {
      throw new ImportError(NOT_OURS);
    }
    const read = readManifest(
      value,
      { min: EUCLIP_FILE_VERSION, max: EUCLIP_FILE_VERSION },
      'path',
    );
    for (const sound of read.sounds) {
      if (!safeEntryName(sound.where) || sound.where.endsWith('/')) {
        throw new ImportError(DAMAGED_SOUNDS);
      }
      if (!declared.has(sound.where)) {
        throw new ImportError(
          `The sound "${sound.name}" is missing from this file.`,
        );
      }
    }
    const manifest = leaveOutNonAudio(read);

    let total = manifestSize;
    const wanted = new Set<string>();
    for (const sound of manifest.sounds) {
      const size = declared.get(sound.where)!;
      if (size > MAX_FILE_BYTES) throw tooBig(sound.name);
      if (!wanted.has(sound.where)) {
        total += size;
        wanted.add(sound.where);
      }
      if (total > MAX_TOTAL_BYTES) {
        throw new ImportError(
          'The sounds in this file are bigger together than a project can hold.',
        );
      }
    }
    const data = inflated(wanted);
    const sounds: EmbeddedSound[] = [];
    for (const sound of manifest.sounds) {
      const entry = data[sound.where];
      if (!entry || entry.length !== declared.get(sound.where)) {
        throw new ImportError(
          `The sound "${sound.name}" in this file is damaged.`,
        );
      }
      sounds.push({
        id: sound.id,
        name: sound.name,
        type: sound.type,
        size: entry.length,
        added: sound.added,
        bytes: toBuffer(entry),
      });
    }
    return { doc: manifest.doc, sounds, notes: manifest.notes };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    // (fflate throws for a damaged or truncated archive, an entry it cannot inflate, or one over its size)
    throw new ImportError(DAMAGED_FILE);
  }
}

function readJson(text: string): ParsedFile {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ImportError(NOT_OURS);
  }
  const manifest = leaveOutNonAudio(
    readManifest(
      value,
      { min: EUCLIP_JSON_VERSION, max: EUCLIP_JSON_VERSION },
      'data',
    ),
  );
  const sounds: EmbeddedSound[] = [];
  for (const sound of manifest.sounds) {
    let bytes: ArrayBuffer;
    try {
      bytes = fromBase64(sound.where);
    } catch {
      throw new ImportError(
        `The sound "${sound.name}" in this file is damaged.`,
      );
    }
    sounds.push({
      id: sound.id,
      name: sound.name,
      type: sound.type,
      size: bytes.byteLength,
      added: sound.added,
      bytes,
    });
  }
  return { doc: manifest.doc, sounds, notes: manifest.notes };
}

/**
 * Reads and checks a file: the zip of version 2, or the JSON text (or its bytes) of version 1. Throws an
 * ImportError saying what is wrong.
 */
export function parseEuclipFile(input: Uint8Array | string): ParsedFile {
  if (typeof input !== 'string' && isZip(input)) return readArchive(input);
  let text: string;
  try {
    text = typeof input === 'string' ? input : strFromU8(input);
  } catch {
    throw new ImportError(NOT_OURS);
  }
  return readJson(text);
}

function sameBytes(a: ArrayBuffer, b: ArrayBuffer): boolean {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  for (let at = 0; at < x.length; at++) if (x[at] !== y[at]) return false;
  return true;
}

/**
 * Puts a file's embedded sounds on the shelf, and says which shelf key each is now under. A sound the
 * shelf already has is not added again: nothing in a stored sound is a content hash, so it is the same
 * name and size, confirmed by comparing the bytes. Throws an ImportError for bytes that are not valid
 * or too big.
 */
export async function shelveEmbedded(
  sounds: readonly EmbeddedSound[],
  files: FileStorage,
): Promise<Map<string, string>> {
  const keys = new Map<string, string>();
  const shelf = await files.list();
  for (const sound of sounds) {
    const bytes = sound.bytes;
    if (bytes.byteLength > MAX_FILE_BYTES) {
      throw new ImportError(
        `The sound "${sound.name}" in this file is too big.`,
      );
    }
    let key: string | undefined;
    for (const entry of shelf) {
      if (entry.name !== sound.name || entry.size !== bytes.byteLength)
        continue;
      const stored = await files.get(entry.id);
      if (stored && sameBytes(stored.bytes, bytes)) {
        key = entry.id;
        break;
      }
    }
    if (key === undefined) {
      key = newFileId();
      await files.put(key, {
        bytes,
        name: sound.name,
        type: sound.type,
        added: Date.now(),
      });
      shelf.push({
        id: key,
        name: sound.name,
        type: sound.type,
        size: bytes.byteLength,
        added: Date.now(),
      });
    }
    keys.set(sound.id, key);
  }
  return keys;
}

/** The document with its own-file sounds pointing at the keys they now have on the shelf. */
export function withShelfKeys(
  doc: ProjectDocument,
  keys: ReadonlyMap<string, string>,
): ProjectDocument {
  return {
    ...doc,
    samples: Object.fromEntries(
      Object.entries(doc.samples).map(([name, source]) => [
        name,
        source.file !== undefined && keys.has(source.file)
          ? { ...source, file: keys.get(source.file)! }
          : source,
      ]),
    ),
  };
}

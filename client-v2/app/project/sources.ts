/**
 * Where a project's sound may come from. A document is somebody else's, and a sound's source is fetched
 * when the project opens, so only these forms are allowed (see sanitise.ts, which drops the rest, and
 * audio/runner/sounds.ts, which asks again before any request):
 *
 * - `url`: a built-in sound, `/samples/name.wav` (the app's own folder; the app is served from `/` in
 *   development and in production), with at most a short plain query.
 * - `library`: a path in the sound library, `/Boss DR110/110KIK.mp3`. The app builds the address from
 *   it (library/client.ts), so it is only a path: no `.` or `..` step, no empty step, no backslash.
 * - `file`: the key of one of the person's own files on their shelf (`f-…`). Never an address.
 *
 * No other address is allowed: not a scheme (`https:`, `data:`, `blob:`, `javascript:`), not `//host`,
 * not a path outside `/samples/`. The app makes no address of its own for a document to keep.
 */
import type { SampleSource } from 'client-v2/project/schema';
import { MAX_ID_CHARS } from 'client-v2/project/limits';

const AUDIO_EXTENSIONS = 'wav|mp3|ogg|oga|opus|flac|m4a|aac|webm';
const BUILT_IN_URL = new RegExp(
  `^/samples/[A-Za-z0-9][A-Za-z0-9._-]{0,63}\\.(?:${AUDIO_EXTENSIONS})(?:\\?[A-Za-z0-9._=&-]{1,64})?$`,
  'i',
);
const LIBRARY_PATH_MAX = 512;
const FILE_KEY = new RegExp(`^[A-Za-z0-9_-]{1,${MAX_ID_CHARS}}$`);

export function isSafeSoundUrl(url: unknown): url is string {
  return typeof url === 'string' && BUILT_IN_URL.test(url);
}

export function isSafeLibraryPath(path: unknown): path is string {
  if (typeof path !== 'string' || path === '' || path.length > LIBRARY_PATH_MAX)
    return false;
  if (!path.startsWith('/') || path.startsWith('//')) return false;
  // eslint-disable-next-line no-control-regex
  if (path.includes('\\') || /[\u0000-\u001f\u007f]/.test(path)) return false;
  const steps = path.slice(1).split('/');
  if (steps[steps.length - 1] === '') steps.pop();
  return steps.every(
    (step) =>
      step !== '' && step !== '.' && step !== '..' && !/^\.+$/.test(step),
  );
}

export function isSafeFileKey(key: unknown): key is string {
  return typeof key === 'string' && FILE_KEY.test(key);
}

/**
 * The address to fetch a sound from, or undefined: a file is read from the shelf, not fetched, and a
 * source that is not allowed gives nothing to fetch.
 */
export function fetchableUrl(
  source: SampleSource,
  libraryUrl: (path: string) => string | undefined,
): string | undefined {
  if (source.library !== undefined) {
    return isSafeLibraryPath(source.library)
      ? libraryUrl(source.library)
      : undefined;
  }
  return isSafeSoundUrl(source.url) ? source.url : undefined;
}

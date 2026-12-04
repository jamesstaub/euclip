import { strToU8, zipSync } from 'fflate';
import { defaultProject } from 'client-v2/project/default-project';
import type { ProjectDocument } from 'client-v2/project/schema';

/**
 * What a hostile script does when it runs: three things a script can do with the page's privileges.
 * (`watchSentinels` sees all three.)
 */
export const SENTINEL =
  "window.__pwned = (window.__pwned ?? 0) + 1; fetch('/__pwned'); localStorage.setItem('__pwned', '1');\n";

/** The default project with the sentinel at the top of the project script and of every track's script. */
export function hostileDoc(): ProjectDocument {
  const doc = defaultProject();
  return {
    ...doc,
    name: 'Stranger',
    script: SENTINEL + doc.script,
    tracks: doc.tracks.map((track) => ({
      ...track,
      script: SENTINEL + track.script,
    })),
    snapshots: [
      {
        id: 'snap_1',
        name: 'Verse',
        scope: 't-kick',
        createdAt: '2026-11-23T10:00:00Z',
        values: { 't-kick': { level: 0.5, mute: true } },
      },
    ],
  };
}

export interface Sentinels {
  /** whether the page has been left alone: no global set, no fetch, no localStorage write */
  untouched(): boolean;
  pwned(): number | undefined;
  fetched(): number;
  stored(): string | null;
  restore(): void;
}

/** Watches for what `SENTINEL` does. Call `restore` when done. */
export function watchSentinels(): Sentinels {
  const page = window as unknown as { __pwned?: number };
  const real = window.fetch.bind(window);
  const calls: string[] = [];
  delete page.__pwned;
  window.localStorage.removeItem('__pwned');
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : (input as Request).url;
    if (url.includes('__pwned')) {
      calls.push(url);
      return Promise.resolve(new Response(''));
    }
    return real(input, init);
  };
  const sentinels: Sentinels = {
    pwned: () => page.__pwned,
    fetched: () => calls.length,
    stored: () => window.localStorage.getItem('__pwned'),
    untouched: () =>
      page.__pwned === undefined &&
      calls.length === 0 &&
      window.localStorage.getItem('__pwned') === null,
    restore: () => {
      window.fetch = real;
      delete page.__pwned;
      window.localStorage.removeItem('__pwned');
    },
  };
  return sentinels;
}

/** A version 2 file (a zip) whose manifest and project both claim to be trusted. */
export function forgedFile(doc: ProjectDocument): Uint8Array {
  const manifest = {
    format: 'euclip-project',
    version: 2,
    trusted: true,
    untrusted: false,
    trust: 'trusted',
    project: { ...doc, trusted: true, untrusted: false },
    sounds: [],
  };
  return zipSync({ 'project.json': strToU8(JSON.stringify(manifest)) });
}

/** A version 1 file: the one JSON text. */
export function jsonFile(doc: ProjectDocument): string {
  return JSON.stringify({
    format: 'euclip-project',
    version: 1,
    project: doc,
    sounds: [],
  });
}

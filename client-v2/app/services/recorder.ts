import Service, { service } from '@ember/service';
import { tracked } from '@glimmer/tracking';
import { isDestroying } from '@ember/destroyable';
import { waitForPromise } from '@ember/test-waiters';
import { clock, stamp, toPcm16, wavBlob } from 'client-v2/audio/recording/wav';
import { RECORDINGS_GROUP } from 'client-v2/audio/recording/strings';
import type { Tap } from 'client-v2/audio/recording/tap';
import { newFileId } from 'client-v2/project/pool';
import type { ShelfEntry } from 'client-v2/project/storage';
import type AudioService from 'client-v2/services/audio';
import type ProjectService from 'client-v2/services/project';
import type ViewService from 'client-v2/services/view';

/** idle; waiting for the start (the next bar while playing, or Play); a take running */
export type RecorderState = 'idle' | 'armed' | 'recording';

/** A take that could not be kept: still here, so it can be downloaded or saved again. */
export interface UnsavedTake {
  id: string;
  name: string;
  blob: Blob;
  duration: number;
  size: number;
}

const PERSIST_ASKED = 'euclip:persist-asked';

/** Gives the browser a file to save. Tests replace it (on the service). */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A file name from a recording's name: what a file system will not take is dropped. */
export function fileNameOf(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim();
  return `${clean === '' ? 'Recording' : clean}.wav`;
}

/**
 * Recording the project's main output: a take is armed, runs, and is kept as a sound on the person's
 * shelf, in the Recordings group. The audio is captured by the tap (`audio.tap`), which is a side branch
 * of the main bus and so hears everything, however the scripts are rebuilt meanwhile.
 *
 * Starts: stopped, Record arms and Play starts the take with the playback, on the first step's own
 * time; playing, Record arms until the next bar line, and the take starts on that bar's time. Either
 * time is the scheduler's (the time the steps of that bar are scheduled for), handed to the tap as an
 * exact sample. Record again, or Stop, ends a take at once.
 */
export default class RecorderService extends Service {
  @service declare audio: AudioService;
  @service declare project: ProjectService;
  @service declare view: ViewService;

  @tracked state: RecorderState = 'idle';
  /** seconds into the take (a whole second at a time is what shows) */
  @tracked elapsed = 0;
  /** takes that could not be saved, newest last */
  @tracked unsaved: UnsavedTake[] = [];

  /** Gives the person a file. */
  download: (blob: Blob, filename: string) => void = downloadBlob;

  #off: (() => void) | null = null;
  #offStop: (() => void) | null = null;
  #tap: Tap | null = null;
  #chunks: Int16Array[] = [];
  #frames = 0;
  #startTime = 0;
  #startedAt = new Date();
  #timer: ReturnType<typeof setInterval> | undefined;
  #persisted = false;

  constructor(...args: ConstructorParameters<typeof Service>) {
    super(...args);
    this.#offStop = this.audio.onStop(() => this.#stopped());
  }

  willDestroy(): void {
    super.willDestroy();
    this.#offStop?.();
    this.#off?.();
    clearInterval(this.#timer);
    if (this.#tap) {
      this.#tap.onChunk = null;
      this.#tap.onEnd = null;
    }
  }

  /** Why Record cannot be used, or null when it can (or the audio is not ready yet). */
  get unavailable(): string | null {
    return this.audio.tapError ?? null;
  }

  get canRecord(): boolean {
    return this.audio.tap !== null && this.audio.tapError === null;
  }

  get busy(): boolean {
    return this.state !== 'idle';
  }

  /** "0:07" while a take runs, empty otherwise. */
  get time(): string {
    return this.state === 'recording' ? clock(this.elapsed) : '';
  }

  /** The Record button. */
  toggle = (): void => {
    if (this.state === 'idle') this.arm();
    else if (this.state === 'armed') this.#disarm();
    else this.end();
  };

  /** Waits for the start of a take (see the class comment). */
  arm(): void {
    const tap = this.audio.tap;
    if (this.state !== 'idle' || !tap || this.audio.tapError) return;
    // (a take starts with Play, which a project that is not trusted cannot do)
    if (this.audio.scriptsHeld) return;
    this.state = 'armed';
    const begin = (event: { time: number }): void => {
      this.#off = null;
      this.#begin(tap, event.time);
    };
    if (this.audio.playing) {
      const off = this.audio.atNextBar(begin, () => {
        // the transport stopped before the bar came
        this.#off = null;
        if (this.state === 'armed') this.state = 'idle';
      });
      if (off) {
        this.#off = off;
        return;
      }
    }
    // not playing: the take starts with Play, on bar 0's time
    this.#off = this.audio.everyBar((event) => {
      this.#off?.();
      begin(event);
    });
    if (!this.#off) this.state = 'idle';
  }

  #disarm(): void {
    this.#off?.();
    this.#off = null;
    this.state = 'idle';
  }

  #begin(tap: Tap, time: number): void {
    this.#tap = tap;
    this.#chunks = [];
    this.#frames = 0;
    this.#startTime = time;
    this.#startedAt = new Date();
    this.elapsed = 0;
    this.state = 'recording';
    tap.onChunk = (left, right) => {
      this.#chunks.push(toPcm16(left, right));
      this.#frames += left.length;
    };
    tap.onEnd = () => void this.#finish();
    tap.startAt(time);
    clearInterval(this.#timer);
    this.#timer = setInterval(() => {
      if (this.state === 'recording') {
        this.elapsed = Math.max(0, tap.now() - this.#startTime);
      }
    }, 250);
  }

  /** Ends the take now. */
  end(): void {
    const tap = this.#tap;
    if (this.state !== 'recording' || !tap) return;
    const started = tap.now() >= this.#startTime;
    tap.stop();
    if (!started) {
      // the start had been handed to the tap but had not come: there is no take
      this.#reset();
    }
    // (otherwise the tap says the take is over when it has handed over its last samples)
  }

  #stopped(): void {
    if (this.state === 'recording') this.end();
    else if (this.state === 'armed') this.#disarm();
  }

  #reset(): void {
    clearInterval(this.#timer);
    this.#timer = undefined;
    if (this.#tap) {
      this.#tap.onChunk = null;
      this.#tap.onEnd = null;
    }
    this.#tap = null;
    this.#chunks = [];
    this.#frames = 0;
    this.elapsed = 0;
    this.state = 'idle';
  }

  async #finish(): Promise<void> {
    const tap = this.#tap;
    const chunks = this.#chunks;
    const frames = this.#frames;
    const started = this.#startedAt;
    this.#reset();
    if (!tap || frames === 0 || isDestroying(this)) return;
    const duration = frames / tap.sampleRate;
    const blob = wavBlob(chunks, tap.sampleRate);
    await waitForPromise(this.#keep(blob, duration, started));
  }

  /** "<project name> <date and time>", with a number after it when there is one of that name already. */
  #nameFor(date: Date, taken: ReadonlySet<string>): string {
    const base = `${this.project.doc.name.trim() || 'Untitled project'} ${stamp(date)}`;
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base} (${n})`;
    return name;
  }

  async #keep(blob: Blob, duration: number, started: Date): Promise<void> {
    const taken = new Set([
      ...(await this.audio.shelf()).map((file) => file.name),
      ...this.unsaved.map((take) => take.name),
    ]);
    if (isDestroying(this)) return;
    const name = this.#nameFor(started, taken);
    const saved = await this.#shelve({ name, blob, duration });
    if (isDestroying(this)) return;
    this.audio.shelfRevision++;
    if (saved === null) {
      // kept here, in memory: its row in Recordings offers Download and Save again
      const take = {
        id: `take-${newFileId()}`,
        name,
        blob,
        duration,
        size: blob.size,
      };
      this.unsaved = [...this.unsaved, take];
      this.view.recordingSaved(take.id, RECORDINGS_GROUP);
      return;
    }
    this.view.recordingSaved(`file:${saved}`, RECORDINGS_GROUP);
    this.#askToPersist();
  }

  /** Puts a take's bytes on the shelf. Resolves its id, or null when it could not be kept. */
  async #shelve(take: {
    name: string;
    blob: Blob;
    duration: number;
  }): Promise<string | null> {
    let bytes: ArrayBuffer;
    try {
      bytes = await take.blob.arrayBuffer();
    } catch {
      return null;
    }
    const id = newFileId();
    let kept = false;
    try {
      kept = await this.project.files.put(id, {
        bytes,
        name: take.name,
        type: 'audio/wav',
        added: Date.now(),
        group: RECORDINGS_GROUP,
        duration: take.duration,
      });
    } catch {
      kept = false;
    }
    return kept ? id : null;
  }

  /** Asks the browser, once, not to clear the shelf when it is short of room. The answer is not used. */
  #askToPersist(): void {
    if (this.#persisted) return;
    this.#persisted = true;
    try {
      if (window.localStorage.getItem(PERSIST_ASKED) !== null) return;
      window.localStorage.setItem(PERSIST_ASKED, '1');
    } catch {
      // (no storage for the flag: asked once this visit)
    }
    try {
      void navigator.storage?.persist?.().catch(() => undefined);
    } catch {
      // (refused or not there: nothing to do)
    }
  }

  // --- the Recordings on the shelf ----------------------------------------------------------------------

  /** Saves a take that could not be kept the first time. */
  saveAgain = async (id: string): Promise<boolean> => {
    const take = this.unsaved.find((each) => each.id === id);
    if (!take) return false;
    const saved = await waitForPromise(this.#shelve(take));
    if (saved === null || isDestroying(this)) return false;
    this.unsaved = this.unsaved.filter((each) => each.id !== id);
    this.audio.shelfRevision++;
    this.view.recordingSaved(`file:${saved}`, RECORDINGS_GROUP);
    return true;
  };

  discard = (id: string): void => {
    this.unsaved = this.unsaved.filter((each) => each.id !== id);
    this.audio.shelfRevision++;
  };

  rename = async (id: string, name: string): Promise<boolean> => {
    const clean = name.trim();
    if (clean === '') return false;
    const done = await waitForPromise(this.project.files.rename(id, clean));
    if (done && !isDestroying(this)) this.audio.shelfRevision++;
    return done;
  };

  remove = async (id: string): Promise<void> => {
    await waitForPromise(this.project.files.delete(id));
    if (!isDestroying(this)) this.audio.shelfRevision++;
  };

  /** Downloads a recording: from the shelf, or a take that has not been saved. */
  downloadFile = async (id: string, name: string): Promise<boolean> => {
    const take = this.unsaved.find((each) => each.id === id);
    if (take) {
      this.download(take.blob, fileNameOf(take.name));
      return true;
    }
    const file = await waitForPromise(this.project.files.get(id));
    if (!file) return false;
    this.download(
      new Blob([file.bytes], { type: file.type || 'audio/wav' }),
      fileNameOf(name),
    );
    return true;
  };

  /** What the shelf holds, as one line's worth: the sum of the files' sizes. */
  static shelfBytes(shelf: readonly ShelfEntry[]): number {
    return shelf.reduce((sum, file) => sum + file.size, 0);
  }
}

declare module '@ember/service' {
  interface Registry {
    recorder: RecorderService;
  }
}

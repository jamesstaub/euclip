/**
 * Sets that script code makes on its own (a poll listener, a step callback, a timer: `control.set()`
 * outside a person's gesture) reach the sound and the screen at once, but are written to the project
 * document rarely: the first set of a quiet control is written at once; those that follow are held, the
 * latest one wins, and it is written when `AUTOMATED_WRITE_MS` is over (so a control is written at most
 * once per that time, and the last value of a stream always is), and everything held is written when
 * something needs the document to be whole (a save, an export, a snapshot, closing the project: `flush`).
 *
 * Plain data and timers, no framework: the project service owns one, and writes through `commit`.
 */
import { applyOperation, type Operation } from 'client-v2/project/operations';
import type { ProjectDocument } from 'client-v2/project/schema';

/** At most one write to the document per control in this time (ms). */
export const AUTOMATED_WRITE_MS = 500;

/** The one kind of operation held here. */
export type AutomatedSet = Extract<Operation, { type: 'setControlValue' }>;

export class AutomatedSets {
  /**
   * A control that was written lately is cooling: `timer` runs until it may be written again, and `op`
   * is the latest set made meanwhile, if any.
   */
  readonly #cooling = new Map<
    string,
    { op?: AutomatedSet; timer: ReturnType<typeof setTimeout> }
  >();
  readonly #commit: (op: AutomatedSet) => void;
  readonly #wait: number;
  /** how many controls have a set held back */
  #held = 0;
  /** a number that changes whenever what is held does */
  revision = 0;

  constructor(commit: (op: AutomatedSet) => void, wait = AUTOMATED_WRITE_MS) {
    this.#commit = commit;
    this.#wait = wait;
  }

  static #id(scope: string, key: string): string {
    return `${scope}\u0000${key}`;
  }

  /**
   * A set: written at once when the control has been quiet for the wait; otherwise held (it replaces
   * the one held for the same control) and written when the wait is over. So a control is written at
   * most once per wait, and the last value of a stream always is.
   */
  hold(op: AutomatedSet): void {
    const id = AutomatedSets.#id(op.scope, op.key);
    const cooling = this.#cooling.get(id);
    if (cooling) {
      if (!cooling.op) this.#held++;
      cooling.op = op;
      this.revision++;
      return;
    }
    this.#cool(id);
    this.#commit({ ...op, auto: true });
  }

  #cool(id: string): void {
    const timer = setTimeout(() => {
      const cooling = this.#cooling.get(id);
      if (!cooling) return;
      this.#cooling.delete(id);
      if (cooling.op) {
        this.#held--;
        this.revision++;
        this.#cool(id); // (written now: it cools again)
        this.#commit({ ...cooling.op, auto: true });
      }
    }, this.#wait);
    this.#cooling.set(id, { timer });
  }

  /** Writes everything held, now. (The controls keep cooling.) */
  flush(): void {
    for (const cooling of this.#cooling.values()) {
      const op = cooling.op;
      if (!op) continue;
      delete cooling.op;
      this.#held--;
      this.revision++;
      this.#commit({ ...op, auto: true });
    }
  }

  /** Forgets what is held for one control (a person moved it: theirs is the later word). */
  drop(scope: string, key: string): void {
    const cooling = this.#cooling.get(AutomatedSets.#id(scope, key));
    if (!cooling?.op) return;
    delete cooling.op;
    this.#held--;
    this.revision++;
  }

  /** Forgets everything held (the document was replaced: an undo, another project). */
  clear(): void {
    for (const { timer } of this.#cooling.values()) clearTimeout(timer);
    this.#cooling.clear();
    if (this.#held > 0) this.revision++;
    this.#held = 0;
  }

  /** How many controls have a set held back. */
  get size(): number {
    return this.#held;
  }

  #over:
    | { doc: ProjectDocument; revision: number; out: ProjectDocument }
    | undefined;

  /**
   * The document with what is held written in: how the sound and the screen see it. (Worked out again
   * only when the document or what is held has changed.)
   */
  over(doc: ProjectDocument): ProjectDocument {
    if (this.#held === 0) return doc;
    const cached = this.#over;
    if (cached && cached.doc === doc && cached.revision === this.revision) {
      return cached.out;
    }
    let out = doc;
    for (const { op } of this.#cooling.values()) {
      if (op) out = applyOperation(out, { ...op, auto: true });
    }
    this.#over = { doc, revision: this.revision, out };
    return out;
  }
}

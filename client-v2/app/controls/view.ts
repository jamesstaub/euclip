/** Small pure helpers over what the runner says about a control, shared by the widgets. */
import type { ControlView } from 'client-v2/audio/runner';
import {
  lengthAt,
  lengthIndex,
  mapping,
  type Mapping,
} from 'client-v2/controls/modes';
import type { StoredValue } from 'client-v2/project/schema';

/** How a number control's travel maps to values, in the mode it is in. Null for a control that is not a number. */
export function mappingOf(control: ControlView): Mapping | null {
  return control.meta.kind === 'number'
    ? mapping(control.mode, control.meta)
    : null;
}

export function numberOf(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

/**
 * The number a control's mapping works on for its value. Mostly the value itself; a synced control
 * stores a note length (a string), which its mapping knows as a place in its list.
 */
export function domainOf(control: ControlView): number {
  if (control.mode === 'synced' && control.meta.kind === 'number') {
    return typeof control.value === 'string'
      ? lengthIndex(control.value, control.meta.syncAs)
      : 0;
  }
  return numberOf(control.value);
}

/** What to store for a number the control's mapping gave: the number, or for a synced control its note length. */
export function storedOf(control: ControlView, value: number): StoredValue {
  return control.mode === 'synced' && control.meta.kind === 'number'
    ? lengthAt(value, control.meta.syncAs)
    : value;
}

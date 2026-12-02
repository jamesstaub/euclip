/**
 * Marks along a control's travel: the values its mapping marks (`Mapping.marks`), and the stops a drag
 * comes to on them where the mapping snaps. Pure functions in positions (0..1), shared by every
 * control that draws them.
 */
import type { Mapping } from 'client-v2/controls/modes';

/** How near a mark, as a share of the travel, a drag must come to stop on it (about 5px of a knob's). */
export const SNAP_RANGE = 0.03;

/** The marks' positions along the travel, in order, each once. */
export function markPositions(
  mapping: Mapping,
  values: readonly number[] = (mapping.marks ?? []).map((mark) => mark.value),
): number[] {
  const seen = new Set<string>();
  const positions: number[] = [];
  for (const value of values) {
    const position = mapping.toPosition(value);
    const key = position.toFixed(4);
    if (seen.has(key)) continue;
    seen.add(key);
    positions.push(position);
  }
  return positions.sort((a, b) => a - b);
}

/** Where a drag at `position` rests: on a mark it has come near, where the mapping snaps, else where it is. */
export function snapPosition(mapping: Mapping, position: number): number {
  if (!mapping.snap) return position;
  let best = position;
  let distance = SNAP_RANGE;
  for (const at of markPositions(mapping)) {
    const off = Math.abs(at - position);
    if (off <= distance) {
      best = at;
      distance = off;
    }
  }
  return best;
}

/**
 * The next mark from `position` in a direction (1 up, -1 down), for Page Up and Page Down on a control
 * that snaps; null where there is none that way (the key then goes to the end).
 */
export function nextMark(
  mapping: Mapping,
  position: number,
  direction: 1 | -1,
): number | null {
  const positions = markPositions(mapping);
  const ahead =
    direction > 0
      ? positions.find((at) => at > position + 1e-6)
      : positions.reverse().find((at) => at < position - 1e-6);
  return ahead ?? null;
}

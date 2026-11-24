/**
 * Where a dragged snapshot (or section) lands on the song's timeline, worked out from where the pointer is.
 * Pure: the boxes of the sections in, a target out.
 */

/** A section's box on the screen. */
export interface SectionBox {
  id: string;
  left: number;
  right: number;
}

/** `insert`: a new section goes in before the one now at `index` (the section count for the end); `replace`: the section takes the snapshot. */
export type DropTarget =
  { kind: 'insert'; index: number } | { kind: 'replace'; id: string };

/** The outer fraction of a block on each side that means "between", not "on". */
export const EDGE_ZONE = 0.25;

/**
 * Across a block: its first quarter is the gap before it, its last quarter the gap after it, the middle is
 * the block itself (`canReplace` false, for a section being moved: the whole block is a gap, split in the
 * middle). Past the last section (or on an empty timeline) it is the end.
 */
export function dropTargetAt(
  x: number,
  boxes: readonly SectionBox[],
  canReplace: boolean,
): DropTarget {
  for (const [index, box] of boxes.entries()) {
    if (x > box.right) continue;
    const across = (x - box.left) / Math.max(box.right - box.left, 1);
    if (canReplace && across >= EDGE_ZONE && across <= 1 - EDGE_ZONE) {
      return { kind: 'replace', id: box.id };
    }
    return { kind: 'insert', index: across < 0.5 ? index : index + 1 };
  }
  return { kind: 'insert', index: boxes.length };
}

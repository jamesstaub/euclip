import {
  PROJECT_SCOPE,
  type ArrangementSection,
  type ProjectDocument,
  type Snapshot,
} from 'client-v2/project/schema';

/** The next free section id: `sec_1`, `sec_2`, … (ids of removed sections are not reused while a later one stands). */
export function newSectionId(doc: ProjectDocument): string {
  let highest = 0;
  for (const section of doc.arrangement.sections) {
    const n = /^sec_(\d+)$/.exec(section.id)?.[1];
    if (n !== undefined) highest = Math.max(highest, Number(n));
  }
  return `sec_${highest + 1}`;
}

/** The snapshot a section stands on, when it is there and is one of the whole project. */
export function snapshotOfSection(
  doc: ProjectDocument,
  section: ArrangementSection,
): Snapshot | undefined {
  return doc.snapshots.find(
    (snap) => snap.id === section.snapshotId && snap.scope === PROJECT_SCOPE,
  );
}

/**
 * The index of the section that plays after the one at `from` (-1 for none yet): the next one with a
 * snapshot, skipping the rest; after the last, the first that plays again when `loop`, else null.
 */
export function nextPlayable(
  doc: ProjectDocument,
  from: number,
  loop: boolean,
): number | null {
  const sections = doc.arrangement.sections;
  for (let i = from + 1; i < sections.length; i++) {
    if (snapshotOfSection(doc, sections[i]!)) return i;
  }
  if (!loop) return null;
  for (let i = 0; i < Math.min(from + 1, sections.length); i++) {
    if (snapshotOfSection(doc, sections[i]!)) return i;
  }
  return null;
}

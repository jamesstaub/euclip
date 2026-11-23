import type { TOC } from '@ember/component/template-only';
import { htmlSafe } from '@ember/template';
import { pictureOf, type PictureRow } from 'client-v2/project/snapshot-picture';
import type { Snapshot } from 'client-v2/project/schema';

export interface SnapshotPictureSignature {
  Element: HTMLSpanElement;
  Args: { snapshot: Pick<Snapshot, 'values'> };
}

function rows(snapshot: Pick<Snapshot, 'values'>): PictureRow[] {
  return pictureOf(snapshot);
}

function count(list: readonly unknown[]) {
  return htmlSafe(`--rows: ${Math.max(list.length, 1)}`);
}

/**
 * What a snapshot holds, as a picture: one thin row per track, 16 steps of its first step grid, lit
 * where the stored pattern is on. Drawn from the snapshot's values alone (project/snapshot-picture.ts).
 * It says nothing to assistive tech: the card names the snapshot and its state.
 */
const SnapshotPicture: TOC<SnapshotPictureSignature> = <template>
  <span
    class="picture"
    aria-hidden="true"
    style={{count (rows @snapshot)}}
    data-test-picture
    ...attributes
  >
    {{#each (rows @snapshot) key="scope" as |row|}}
      <span class="picture__row" data-muted={{if row.muted "true"}}>
        {{#if row.cells}}
          {{#each row.cells as |cell|}}
            <span class="picture__cell" data-cell={{cell}}></span>
          {{/each}}
        {{else}}
          <span class="picture__line"></span>
        {{/if}}
      </span>
    {{/each}}
  </span>
</template>;

export default SnapshotPicture;

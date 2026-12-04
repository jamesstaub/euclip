import type { TOC } from '@ember/component/template-only';
import { META_TEXT } from 'client-v2/help/meta-text';

/** A link to another site: it opens in a new tab, and says so after its name. */
const MetaLink: TOC<{
  Element: HTMLAnchorElement;
  Args: { url: string };
  Blocks: { default: [] };
}> = <template>
  <a
    href={{@url}}
    target="_blank"
    rel="noopener noreferrer"
    ...attributes
  >{{yield}}<span class="sr-only"> {{META_TEXT.newTab}}</span></a>
</template>;

export default MetaLink;

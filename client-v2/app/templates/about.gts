import type { TOC } from '@ember/component/template-only';
import { LinkTo } from '@ember/routing';
import MetaLink from 'client-v2/components/meta-link';
import MetaPage from 'client-v2/components/meta-page';
import type { AboutText } from 'client-v2/utils/about-text';

const About: TOC<{ Args: { model: AboutText } }> = <template>
  <MetaPage @title={{@model.title}}>
    <h1 class="meta__title" data-test-meta-title>{{@model.title}}</h1>
    <p class="meta__lead">{{@model.intro}}</p>
    <p data-test-about-tutorial>
      {{@model.tutorialPointer}}
      <LinkTo @route="tutorial">{{@model.tutorialLink}}</LinkTo>.
    </p>
    {{#each @model.sections as |block|}}
      <section
        class="meta__section"
        aria-labelledby="about-{{block.id}}"
        data-test-about-section={{block.id}}
      >
        <h2 id="about-{{block.id}}">{{block.heading}}</h2>
        {{#each block.paragraphs as |paragraph|}}
          <p>{{paragraph}}</p>
        {{/each}}
        {{#if block.links}}
          <ul class="meta__links">
            {{#each block.links as |link|}}
              <li><MetaLink @url={{link.url}}>{{link.label}}</MetaLink></li>
            {{/each}}
          </ul>
        {{/if}}
      </section>
    {{/each}}
  </MetaPage>
</template>;

export default About;

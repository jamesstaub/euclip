import type { TOC } from '@ember/component/template-only';
import { LinkTo } from '@ember/routing';
import MetaPage from 'client-v2/components/meta-page';
import type { TutorialText } from 'client-v2/utils/tutorial-text';

/** (the steps are counted from 1) */
const number = (index: number): number => index + 1;

const Tutorial: TOC<{ Args: { model: TutorialText } }> = <template>
  <MetaPage @title={{@model.title}}>
    <h1 class="meta__title" data-test-meta-title>{{@model.title}}</h1>
    <p class="meta__lead">{{@model.intro}}</p>
    {{#each @model.steps as |step index|}}
      <section
        class="meta__section"
        aria-labelledby="tutorial-{{step.id}}"
        data-test-tutorial-step={{step.id}}
      >
        <h2 id="tutorial-{{step.id}}">
          <span class="meta__eyebrow">{{@model.stepNumber
              (number index)
            }}</span>
          {{step.heading}}
        </h2>
        {{#each step.paragraphs as |paragraph|}}
          <p>{{paragraph}}</p>
        {{/each}}
        {{#if step.example}}
          <figure class="meta__example">
            <figcaption>{{step.example.caption}}</figcaption>
            <pre
              tabindex="0"
              role="region"
              aria-label={{@model.exampleLabel (number index)}}
            ><code>{{step.example.code}}</code></pre>
          </figure>
        {{/if}}
      </section>
    {{/each}}
    <section
      class="meta__section"
      aria-labelledby="tutorial-next"
      data-test-tutorial-next
    >
      <h2 id="tutorial-next">{{@model.nextHeading}}</h2>
      {{#each @model.next.paragraphs as |paragraph|}}
        <p>{{paragraph}}</p>
      {{/each}}
      <p><LinkTo @route="about">{{@model.next.aboutLink}}</LinkTo></p>
    </section>
  </MetaPage>
</template>;

export default Tutorial;

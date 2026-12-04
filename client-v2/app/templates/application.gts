import type { TOC } from '@ember/component/template-only';
import { pageTitle } from 'ember-page-title';
import AppShell from 'client-v2/components/app-shell';
import type ApplicationController from 'client-v2/controllers/application';

const Application: TOC<{ Args: { controller: ApplicationController } }> =
  <template>
    {{pageTitle "Euclip"}}
    {{! the pages around the app (About, Tutorial) take its place and never start it }}
    {{#unless @controller.metaPage}}
      <AppShell />
    {{/unless}}
    {{outlet}}
  </template>;

export default Application;

import Route from '@ember/routing/route';

/** The Tutorial page: its text is its own chunk, loaded when the page is opened. */
export default class TutorialRoute extends Route {
  async model() {
    return (await import('../utils/tutorial-text')).TUTORIAL_TEXT;
  }
}

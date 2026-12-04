import Route from '@ember/routing/route';

/** The About page: its text is its own chunk, loaded when the page is opened. */
export default class AboutRoute extends Route {
  async model() {
    return (await import('../utils/about-text')).ABOUT_TEXT;
  }
}

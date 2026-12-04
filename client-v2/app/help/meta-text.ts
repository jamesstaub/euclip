/**
 * The words of the pages around the app (About and Tutorial) that are needed before their text is: the
 * menu items that open them, the frame they sit in, and the page titles. The pages' own text is in
 * utils/about-text.ts and utils/tutorial-text.ts, which load only when a page is opened (app/utils is one of
 * the folders ember-cli-build.mjs keeps out of the eagerly loaded module map, so each is a chunk of its own).
 */
export const META_TEXT = {
  /** the project menu's Help group */
  aboutItem: 'About',
  tutorialItem: 'Tutorial',
  /** said after the name of a link that opens another tab */
  newTab: '(opens in a new tab)',
  /** the frame */
  navLabel: 'Euclip',
  backToApp: 'Back to the app',
  pagesLabel: 'Pages',
  about: 'About',
  tutorial: 'Tutorial',
  loading: 'Loading…',
  /** what the owner's page titles are (the app's own is "Euclip") */
  newTabNoteLabel: 'Opens in a new tab',
} as const;

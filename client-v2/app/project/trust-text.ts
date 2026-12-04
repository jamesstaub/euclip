/**
 * What the person is told about a project that came from a file and has not been trusted: its scripts
 * have not run (sandbox stage 0; see ProjectService.trust).
 */

export const TRUST_TEXT = {
  /** the banner's name (its heading) */
  title: 'This project came from a file',
  /** what the banner says, in plain words */
  body: 'Its scripts have not run. A script can do anything on this page, so trust this project only if you trust whoever made it.',
  trust: 'Trust this project',
  /** the way to look first: shows the project's script, read only */
  read: 'Read the scripts',
  /** the Play button's name and tooltip while the scripts are held back */
  playLabel: 'Play is off until you trust this project',
  /** what stands in the place of a control, a step grid, a source or a chain that only a script makes */
  empty:
    'Nothing here yet: this project’s script has not run. Read it, then trust the project to run it.',
  /** a track row's line in place of its step grid */
  rowEmpty: 'Script not run',
  /** after the name of a script's editor while it can only be read */
  readOnlyLabel: (label: string): string =>
    `${label} (read only until the project is trusted)`,
  /** the line before what the import left out, when the banner shows it too */
  leftOut: 'Left out of the file:',
  /** the script reference's line on importing */
  referenceLine:
    'A project you import from a file opens with its scripts not run, because a script can do anything on this page. Press Trust this project to run them; until then you can read each script, and Play is off.',
} as const;

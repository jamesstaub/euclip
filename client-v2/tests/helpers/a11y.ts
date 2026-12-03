/**
 * A structural accessibility check for the page as it is drawn, in the place of axe (the suite does not
 * install it, and nothing is added for it). It covers the rules that catch the mistakes a hand-built
 * widget set makes: a control without a name, an ARIA state on the wrong role, an id used twice, a
 * reference to an element that is not there, a hidden element that can still take focus, a role outside
 * the parent it needs. It is not a replacement for a screen reader.
 */

const INTERACTIVE_ROLES = new Set([
  'button',
  'switch',
  'checkbox',
  'radio',
  'slider',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'link',
  'textbox',
  'combobox',
  'listbox',
  'option',
  'spinbutton',
]);

const KNOWN_ROLES = new Set([
  ...INTERACTIVE_ROLES,
  'dialog',
  'alertdialog',
  'group',
  'toolbar',
  'tablist',
  'tabpanel',
  'menu',
  'menubar',
  'none',
  'presentation',
  'status',
  'alert',
  'note',
  'img',
  'list',
  'listitem',
  'separator',
  'region',
  'navigation',
  'search',
  'complementary',
  'application',
  'timer',
  'log',
  'progressbar',
  'grid',
  'row',
  'gridcell',
]);

/** The roles each state or property may be on (an element with no role has its tag's). */
const ALLOWED_ON: Record<string, readonly string[]> = {
  'aria-pressed': ['button'],
  'aria-checked': [
    'checkbox',
    'switch',
    'radio',
    'menuitemcheckbox',
    'menuitemradio',
    'option',
  ],
  'aria-selected': ['tab', 'option', 'row', 'gridcell'],
  'aria-valuenow': ['slider', 'spinbutton', 'progressbar'],
  'aria-orientation': ['slider', 'tablist', 'toolbar', 'separator', 'listbox'],
};

const REQUIRED_PARENT: Record<string, readonly string[]> = {
  tab: ['tablist'],
  menuitem: ['menu', 'menubar'],
  menuitemcheckbox: ['menu', 'menubar'],
  menuitemradio: ['menu', 'menubar'],
};

const FOCUSABLE =
  'button, a[href], input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]';

function implicitRole(element: Element): string {
  const tag = element.tagName.toLowerCase();
  if (tag === 'button') return 'button';
  if (tag === 'a') return element.hasAttribute('href') ? 'link' : '';
  if (tag === 'input') {
    const type = (element.getAttribute('type') ?? 'text').toLowerCase();
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'range') return 'slider';
    if (type === 'number') return 'spinbutton';
    if (type === 'hidden') return '';
    if (type === 'button' || type === 'submit') return 'button';
    return 'textbox';
  }
  if (tag === 'textarea') return 'textbox';
  if (tag === 'select') return 'combobox';
  return '';
}

function roleOf(element: Element): string {
  return element.getAttribute('role') ?? implicitRole(element);
}

function isHidden(element: Element): boolean {
  if (element.closest('[aria-hidden="true"], [hidden], [inert]')) return true;
  const style = getComputedStyle(element);
  return style.display === 'none' || style.visibility === 'hidden';
}

/** Whether the element is drawn at all (its box is in the page). */
function isDrawn(element: Element): boolean {
  return (
    getComputedStyle(element).display !== 'none' &&
    (element as HTMLElement).getClientRects().length > 0
  );
}

function textOf(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  if (!(node instanceof Element)) return '';
  if (node.getAttribute('aria-hidden') === 'true') return '';
  if (node.tagName === 'svg' || node.tagName === 'SVG') {
    return node.querySelector('title')?.textContent ?? '';
  }
  return [...node.childNodes].map(textOf).join(' ');
}

/** The name a control would be given: aria-labelledby, aria-label, a <label>, its content, its title. */
export function accessibleName(element: Element): string {
  const by = element.getAttribute('aria-labelledby');
  if (by) {
    const text = by
      .split(/\s+/)
      .map((id) => element.ownerDocument.getElementById(id))
      .map((target) => (target ? textOf(target) : ''))
      .join(' ')
      .trim();
    if (text) return text;
  }
  const label = element.getAttribute('aria-label')?.trim();
  if (label) return label;
  const labels = (element as HTMLInputElement).labels;
  if (labels && labels.length > 0) {
    const text = [...labels]
      .map((item) => textOf(item))
      .join(' ')
      .trim();
    if (text) return text;
  }
  if (element.tagName === 'IMG')
    return element.getAttribute('alt')?.trim() ?? '';
  if (
    element.tagName === 'INPUT' &&
    ['button', 'submit'].includes(element.getAttribute('type') ?? '')
  ) {
    return element.getAttribute('value')?.trim() ?? '';
  }
  const content = textOf(element).replace(/\s+/g, ' ').trim();
  if (content) return content;
  return element.getAttribute('title')?.trim() ?? '';
}

/** What is wrong inside `root`: one sentence for each problem, naming the element. */
export function accessibilityProblems(
  root: ParentNode = document.querySelector('#ember-testing') ?? document,
): string[] {
  const problems: string[] = [];
  const describe = (element: Element): string => {
    const test = [...element.attributes].find((attribute) =>
      attribute.name.startsWith('data-test-'),
    );
    const classes = element.getAttribute('class')?.split(/\s+/)[0];
    return `<${element.tagName.toLowerCase()}${
      classes ? `.${classes}` : ''
    }${test ? ` ${test.name}` : ''}>`;
  };
  const all = [...root.querySelectorAll('*')];

  // ids are unique
  const seen = new Map<string, Element>();
  for (const element of all) {
    const id = element.getAttribute('id');
    if (!id) continue;
    const first = seen.get(id);
    if (first) problems.push(`id "${id}" is used twice (${describe(element)})`);
    else seen.set(id, element);
  }

  for (const element of all) {
    const role = roleOf(element);
    const explicit = element.getAttribute('role');

    if (explicit && !KNOWN_ROLES.has(explicit)) {
      problems.push(`${describe(element)} has an unknown role "${explicit}"`);
    }

    // a hidden element takes no focus
    if (element.closest('[aria-hidden="true"]')) {
      if (
        element.matches(FOCUSABLE) &&
        element.getAttribute('tabindex') !== '-1' &&
        !(element as HTMLButtonElement).disabled
      ) {
        problems.push(`${describe(element)} is aria-hidden but can take focus`);
      }
      continue;
    }

    // states only on the roles that have them
    for (const [attribute, roles] of Object.entries(ALLOWED_ON)) {
      if (element.hasAttribute(attribute) && !roles.includes(role)) {
        problems.push(
          `${describe(element)} has ${attribute} but is role "${role || 'none'}"`,
        );
      }
    }
    if (role === 'slider' && !element.hasAttribute('aria-valuenow')) {
      if (element.tagName !== 'INPUT') {
        problems.push(`${describe(element)} is a slider with no aria-valuenow`);
      }
    }
    if (
      (role === 'switch' ||
        role === 'checkbox' ||
        role === 'menuitemcheckbox' ||
        role === 'menuitemradio') &&
      explicit &&
      !element.hasAttribute('aria-checked')
    ) {
      problems.push(`${describe(element)} is a ${role} with no aria-checked`);
    }

    // roles that need a parent
    const parents = REQUIRED_PARENT[role];
    if (parents && explicit) {
      const parent = element.parentElement?.closest('[role]');
      const found = [
        ...(function* () {
          let at: Element | null = element.parentElement;
          while (at) {
            const own = at.getAttribute('role');
            if (own && own !== 'none' && own !== 'presentation') {
              yield own;
              return;
            }
            at = at.parentElement;
          }
        })(),
      ];
      if (!found.some((own) => parents.includes(own))) {
        problems.push(
          `${describe(element)} is a ${role} outside a ${parents.join(' or ')}${
            parent ? ` (in a ${parent.getAttribute('role')})` : ''
          }`,
        );
      }
    }

    // a name for everything that is operated
    if (
      (INTERACTIVE_ROLES.has(role) || element.matches('[tabindex]')) &&
      !isHidden(element) &&
      isDrawn(element) &&
      role !== 'option' &&
      !element.matches('.cm-content, .cm-scroller *')
    ) {
      if (!accessibleName(element)) {
        problems.push(
          `${describe(element)} (${role || 'tabindex'}) has no name`,
        );
      }
    }

    // a tabindex on something with no role says nothing about what it is
    if (
      explicit === null &&
      element.hasAttribute('tabindex') &&
      element.getAttribute('tabindex') !== '-1' &&
      !element.matches('button, a, input, select, textarea, [contenteditable]')
    ) {
      problems.push(`${describe(element)} takes focus but has no role`);
    }

    // references point at something
    for (const attribute of ['aria-labelledby', 'aria-describedby']) {
      const value = element.getAttribute(attribute);
      if (!value) continue;
      for (const id of value.split(/\s+/)) {
        if (!element.ownerDocument.getElementById(id)) {
          problems.push(`${describe(element)} ${attribute} "${id}" is missing`);
        }
      }
    }
    const controls = element.getAttribute('aria-controls');
    if (controls && element.getAttribute('aria-expanded') !== 'false') {
      for (const id of controls.split(/\s+/)) {
        if (!element.ownerDocument.getElementById(id)) {
          problems.push(
            `${describe(element)} aria-controls "${id}" is missing`,
          );
        }
      }
    }

    // a form field has a name
    if (
      element.matches('input:not([type="hidden"]), select, textarea') &&
      !isHidden(element) &&
      !accessibleName(element)
    ) {
      problems.push(`${describe(element)} is a field with no label`);
    }
  }

  // an image has a text alternative
  for (const image of root.querySelectorAll('img')) {
    if (!image.hasAttribute('alt')) {
      problems.push(`${describe(image)} has no alt`);
    }
  }
  return problems;
}

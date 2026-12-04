// Checks the built app (after `npm run build`) against the first-load budget in
// docs/plans/euclip-v2-relaunch.md ("Performance budget"): `node scripts/check-bundle-budget.mjs`.
// First load is what dist/index.html asks for before anything runs: the entry module, its modulepreloads
// and the stylesheet. Chunks loaded on demand (the code editor, the synth editor) are not counted, and
// must not appear in the first load.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// `node scripts/check-bundle-budget.mjs [dist-folder]` (default: dist, next to this scripts folder).
const dist = process.argv[2]
  ? resolve(process.argv[2])
  : join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const KB = 1024;
const BUDGET = { jsGzip: 400 * KB, cssGzip: 30 * KB };

const html = readFileSync(join(dist, 'index.html'), 'utf8');
const wanted = (pattern) =>
  [...html.matchAll(pattern)].map((match) => match[1].replace(/^\//, ''));
const js = [
  ...wanted(/<script[^>]*type="module"[^>]*src="([^"]+)"/g),
  ...wanted(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g),
];
const css = wanted(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g);

const read = (file) => readFileSync(join(dist, file));
const size = (files) => {
  let raw = 0;
  let gzip = 0;
  for (const file of files) {
    const bytes = read(file);
    raw += bytes.length;
    gzip += gzipSync(bytes, { level: 9 }).length;
  }
  return { raw, gzip };
};

const failures = [];
const jsSize = size(js);
const cssSize = size(css);
const kb = (n) => `${(n / KB).toFixed(1)} KB`;
console.log(
  `first-load JS:  ${kb(jsSize.raw)} raw, ${kb(jsSize.gzip)} gzip (budget ${kb(BUDGET.jsGzip)}), ${js.length} files`,
);
console.log(
  `first-load CSS: ${kb(cssSize.raw)} raw, ${kb(cssSize.gzip)} gzip (budget ${kb(BUDGET.cssGzip)})`,
);
if (jsSize.gzip > BUDGET.jsGzip)
  failures.push('first-load JS is over its budget');
if (cssSize.gzip > BUDGET.cssGzip)
  failures.push('first-load CSS is over its budget');

// The code editor (CodeMirror) is loaded when the code view opens, not at start.
for (const file of js) {
  if (read(file).toString('utf8').includes('cm-scroller')) {
    failures.push(
      `${file} holds the code editor but is part of the first load`,
    );
  }
}

// A production build must be minified, fingerprinted, free of inline source maps and of development
// and test code. Every .js and .css file under dist is checked.
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
const built = walk(dist).map((path) => path.slice(dist.length + 1));
const code = built.filter((file) => ['.js', '.css'].includes(extname(file)));
// Development-only strings that must be gone from a production build of Ember.
const DEVELOPMENT_ONLY = [
  'Assertion Failed:',
  '@glimmer/debug',
  'ember-testing',
];
for (const file of code) {
  const text = read(file).toString('utf8');
  if (/\/[*/][#@] sourceMappingURL=data:/.test(text))
    failures.push(`${file} has an inline source map`);
  // Indented lines are the mark of code that was not minified. The few small unminified files (the
  // vendor.js stub that sets EmberENV) are under the size where it matters.
  const lines = text.split('\n');
  const indented = lines.filter((line) => /^ {2}/.test(line)).length;
  if (text.length > 4 * KB && indented / lines.length > 0.02)
    failures.push(`${file} is not minified (${indented} indented lines)`);
  if (file.endsWith('.js')) {
    for (const marker of DEVELOPMENT_ONLY) {
      if (text.includes(marker))
        failures.push(`${file} contains development code (${marker})`);
    }
  }
  if (file.startsWith('assets/') && !/-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/.test(file))
    failures.push(`${file} has no content hash in its name`);
}
for (const file of built) {
  if (file.endsWith('.map'))
    failures.push(`${file}: source maps are not served`);
  if (file.startsWith('tests/') || file === 'testem.js')
    failures.push(`${file}: test files in a production build`);
}
console.log(`checked ${code.length} JS and CSS files for minification`);

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  process.exitCode = 1;
} else {
  console.log('within budget');
}

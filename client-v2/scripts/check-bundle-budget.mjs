// Checks the built app (after `npm run build`) against the first-load budget in
// docs/plans/euclip-v2-relaunch.md ("Performance budget"): `node scripts/check-bundle-budget.mjs`.
// First load is what dist/index.html asks for before anything runs: the entry module, its modulepreloads
// and the stylesheet. Chunks loaded on demand (the code editor, the synth editor) are not counted, and
// must not appear in the first load.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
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

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  process.exitCode = 1;
} else {
  console.log('within budget');
}

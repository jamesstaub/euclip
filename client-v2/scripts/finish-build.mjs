// Tidies a production build (run after `vite build`): `node scripts/finish-build.mjs [dist-folder]`.
// Embroider writes the app's EmberENV settings as a classic script, assets/embroider-virtual-vendor-*.js
// (about 300 bytes), which the page loads as a request of its own that blocks the parser, and an empty
// vendor stylesheet nothing links to. The settings go into index.html, in place of the script tag, and the
// two files are removed: one request fewer, and nothing to wait for.
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = process.argv[2]
  ? resolve(process.argv[2])
  : join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const assets = join(dist, 'assets');
const indexPath = join(dist, 'index.html');
let html = readFileSync(indexPath, 'utf8');

for (const name of readdirSync(assets)) {
  if (!/^embroider-virtual-vendor-[\w-]+\.(js|css)$/.test(name)) continue;
  const file = join(assets, name);
  if (name.endsWith('.js')) {
    const tag = new RegExp(
      `<script src="/assets/${name.replace('.', '\\.')}"></script>`,
    );
    if (!tag.test(html)) continue;
    const source = readFileSync(file, 'utf8').replace(
      /<\/script/gi,
      '<\\/script',
    );
    html = html.replace(tag, () => `<script>${source}</script>`);
  } else if (html.includes(name)) {
    continue; // linked: leave it
  } else if (readFileSync(file).length > 0) {
    continue; // not empty: leave it
  }
  rmSync(file);
  console.log(`inlined or removed ${name}`);
}
writeFileSync(indexPath, html);
if (!existsSync(indexPath)) throw new Error('index.html missing');

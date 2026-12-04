// Writes a Brotli (.br) and a gzip (.gz) copy next to each text file of a build, for the server to send
// as is: `node scripts/precompress.mjs [dist-folder]` (default: dist), run after `vite build`.
// Rails' static file middleware (ActionDispatch::Static) looks for <file>.br and <file>.gz for the types
// it treats as compressible (text/* and application/javascript: .html .js .css .txt) and sends the one the
// browser accepts, with Content-Encoding and Vary. Compressing here, once, at the highest level, costs
// the server nothing per request and gives Brotli, which is about 17% smaller than gzip on the code.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { constants, brotliCompressSync, gzipSync } from 'node:zlib';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2]
  ? resolve(process.argv[2])
  : join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.txt']);
const MIN_BYTES = 1024;

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

let files = 0;
let raw = 0;
let br = 0;
for (const file of walk(root)) {
  if (!COMPRESSIBLE.has(extname(file))) continue;
  const bytes = readFileSync(file);
  if (bytes.length < MIN_BYTES) continue;
  const small = brotliCompressSync(bytes, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
    },
  });
  const gz = gzipSync(bytes, { level: 9 });
  writeFileSync(`${file}.br`, small);
  writeFileSync(`${file}.gz`, gz);
  files += 1;
  raw += bytes.length;
  br += small.length;
}
console.log(
  `precompressed ${files} files: ${(raw / 1024).toFixed(0)} KB -> ${(br / 1024).toFixed(0)} KB brotli`,
);

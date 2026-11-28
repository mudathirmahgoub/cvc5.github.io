// Runs after `npm install`: Monaco keeps its own copy of DOMPurify, which
// sanitizes the Markdown of hovers. This puts the newer DOMPurify of
// package.json in its place. Both export the sanitizer as default:
//
//   import purify from './dompurify/dompurify.js';   // in Monaco
//   purify.sanitize('<img src=x onerror=alert(1)>')  // '<img src="x">'

import { copyFileSync, existsSync, readFileSync } from 'node:fs';

const source = 'node_modules/dompurify/dist/purify.es.mjs';
const target = 'node_modules/monaco-editor/esm/vs/base/browser/dompurify/dompurify.js';

if (!existsSync(source) || !existsSync(target)) {
  console.error('latest-dompurify: Monaco or DOMPurify is missing; nothing replaced');
  process.exit(0);
}
const version = (file) => /DOMPurify (\d+\.\d+\.\d+)/.exec(readFileSync(file, 'utf8'))?.[1];
if (!/export \{ \w+ as default \}/.test(readFileSync(source, 'utf8'))) {
  throw new Error(`latest-dompurify: ${source} no longer exports DOMPurify as default`);
}
const before = version(target);
copyFileSync(source, target);
console.log(`latest-dompurify: DOMPurify ${before} -> ${version(target)} in Monaco`);

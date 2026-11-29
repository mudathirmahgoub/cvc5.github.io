// Runs a checker of wasm/checkers/ once, in Node, as the browser does (public/cvc5/checker.js).
//
//   node scripts/run-checker.mjs <name> [/path/in/checker=local/file ...] -- <arguments>
//
//   node scripts/run-checker.mjs ethos /proof.eo=proof.eo -- --require-proof-of-false /proof.eo
//   node scripts/run-checker.mjs logos /proof.cpc=proof.cpc -- /proof.cpc
//
// Prints what the checker prints, then [exit <code>, <ms> ms] on stderr.
// CHECKERS=<folder> runs the checkers of another folder.
import fs from 'node:fs';
import path from 'node:path';

const [name, ...rest] = process.argv.slice(2);
const split = rest.indexOf('--');
if (!name || split < 0) {
  console.error('usage: node scripts/run-checker.mjs <name> [/path=file ...] -- <arguments>');
  process.exit(2);
}
const files = rest.slice(0, split);
const args = rest.slice(split + 1);
const dir =
  process.env['CHECKERS'] ??
  path.join(path.dirname(new URL(import.meta.url).pathname), '../wasm/checkers');

// The checkers are built for Web Workers (-sENVIRONMENT=worker): Node passes for one.
globalThis.WorkerGlobalScope = function () {};
globalThis.self = globalThis;
globalThis.importScripts = () => {};
globalThis.location = { href: 'file://' + path.resolve(dir) + '/' };
const source = fs.readFileSync(path.join(dir, name + '.js'), 'utf8');
(0, eval)(source + '\n;globalThis.createChecker = createChecker;');

let exitCode = null;
const started = Date.now();
const checker = await globalThis.createChecker({
  noInitialRun: true,
  print: (line) => console.log(line),
  printErr: (line) => console.error(line),
  onExit: (code) => (exitCode = code),
  instantiateWasm(imports, done) {
    WebAssembly.instantiate(fs.readFileSync(path.join(dir, name + '.wasm')), imports).then((r) =>
      done(r.instance, r.module),
    );
    return {};
  },
});
for (const file of files) {
  const [target, local] = file.split('=');
  checker.FS.writeFile(target, fs.readFileSync(local));
}
try {
  const code = checker.callMain(args);
  exitCode ??= code;
} catch (error) {
  if (error?.name === 'ExitStatus') {
    exitCode = error.status;
  } else {
    // An abort: as in the browser.
    console.error(String(error?.message ?? error));
    exitCode = 134;
  }
}
console.error(`[exit ${exitCode}, ${Date.now() - started} ms]`);
process.exit(exitCode === 0 ? 0 : 1);

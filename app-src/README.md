# cvc5 online

The source of [cvc5.github.io/app](https://cvc5.github.io/app/): write an SMT-LIB or SyGuS
problem, run cvc5 on it, and check its proofs.

```smt2
(set-logic QF_LIA)
(declare-const x Int)
(assert (> x 0))
(check-sat)    ; sat, shown after this line
(get-model)    ; x = 1, shown as a table
```

- **Run** (`Ctrl/⌘ + Enter`): in your browser (cvc5 in WebAssembly, no server), or on the
  [cvc5 web service](https://github.com/cvc5/webservice). The browser is the default.
- **Prove** (`Ctrl/⌘ + Shift + Enter`): a proof in CPC, Alethe or DOT, checked by Ethos, Logos and
  Carcara, in your browser (the checkers in WebAssembly too) or on the web service.
- **Examples**: the SMT-LIB and SyGuS problems of
  [cvc5](https://github.com/cvc5/cvc5/tree/main/examples/api/smtlib), read from GitHub.
- **Links**: `#code=…` holds the problem itself, so it never expires. `#example=smtlib/sets.smt2`
  opens an example. Links of the previous app (`#examples/smt-lib/sets`, `#temp_…`) still work.

## Develop

```sh
npm install
npm run wasm     # once: cvc5 in WebAssembly, into wasm/
npm run checkers # once: Ethos, Logos and Carcara in WebAssembly, into wasm/checkers/
npm start        # http://localhost:4200/
```

`npm start` forwards `/cvc5services` to a local web service on port 8090: in a clone of
[cvc5/webservice](https://github.com/cvc5/webservice), run `scripts/run-local.sh`.

```sh
npm test         # unit tests
npm run e2e      # end-to-end tests (needs the local web service)
```

## Deploy

On cvc5.github.io:

```sh
npm run build    # builds into ../app, which GitHub Pages serves
```

Commit `app/` with the source.

On another site, e.g. in the folder `cvc5-app` of `you.github.io`:

```sh
npm run build
rsync -a --delete ../app/ ~/you.github.io/cvc5-app/   # --delete drops the files of the last build
cd ~/you.github.io
git add -A cvc5-app && git commit -m "Update cvc5-app" && git push
# https://you.github.io/cvc5-app/, a minute later
```

The page needs no web service: cvc5 and the checkers run in the browser. Its paths are relative, so
any folder works.

For **Server**, the address of the web service is in `public/environment.js` (`app/environment.js`
once built); it can change without a rebuild:

```js
window.cvc5Environment = { apiUrl: 'https://your-host/cvc5services/' };
```

The web service must allow the origin of the page (`allowedOrigins`). To try a site with the web
service on your computer:

```sh
ORIGINS="https://you.github.io" scripts/run-local.sh   # in cvc5/webservice
# then open https://you.github.io/cvc5-app/?api=http://localhost:8090/cvc5services/
```

Other versions of cvc5:

```sh
CVC5_VERSION=1.4.1 npm run wasm                       # cvc5 in the browser
cp ../../webservice/src/main/resources/cvcArguments.json public/cvc5/options.json
```

`options.json` is the list of options shown when the web service cannot be reached.

## The checkers in WebAssembly

`npm run checkers` builds them from source, at the commits that cvc5 1.4.2 pins
(`scripts/build-checkers.sh`). It needs Rust (rustup) and Lean (elan); it installs Emscripten into
`.cache/`. The first build takes about 10 minutes.

| Checker | Language | How                                                                       |
| ------- | -------- | ------------------------------------------------------------------------- |
| Ethos   | C++      | Emscripten, with GMP; the CPC signature of cvc5 is inside, in `/cpc`      |
| Carcara | Rust     | `wasm32-unknown-emscripten`; `rug` uses the same GMP; with `/rewrites.eo` |
| Logos   | Lean     | Lean writes C for Logos and its library; Emscripten compiles it all       |

Each runs in a Web Worker (`public/cvc5/checker.js`); `src/app/core/proofs.ts` reads its verdict as
the web service does:

```sh
ethos --require-proof-of-false /proof.eo   # correct  -> Valid
logos /proof.cpc                           # incorrect -> Rejected
carcara check ... /proof.alethe /problem.smt2   # holey -> Valid, with holes
```

To check that they agree with the native checkers, on the proofs of cvc5's examples
(`TOOLS` is the `tools` folder of the cvc5 web service, for the native checkers):

```sh
TOOLS=~/cvc5-webservice/tools scripts/compare-checkers.sh
# combination ethos: native=[correct] wasm=[correct] SAME
# ...
# 33 SAME, 0 DIFF

node scripts/run-checker.mjs logos /proof.cpc=proof.cpc -- /proof.cpc   # one checker, in Node
```

## Code

| Folder           | What                                                                           |
| ---------------- | ------------------------------------------------------------------------------ |
| `src/app/core`   | Solving, proofs, options, links; the output of cvc5 read as answers and models |
| `src/app/editor` | Monaco, with SMT-LIB highlighting, completion and hovers                       |
| `src/app/panels` | Examples, Output, Proof and Options                                            |
| `public/cvc5`    | `runner.js` runs `cvc5.wasm`, `checker.js` a checker, each in a Web Worker     |
| `e2e`            | Playwright tests                                                               |

Monaco keeps its own copy of DOMPurify; `scripts/latest-dompurify.mjs` replaces it with the newer
one of `package.json` after `npm install`.

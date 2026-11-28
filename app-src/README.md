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

- **Run** (`Ctrl/⌘ + Enter`): on the [cvc5 web service](https://github.com/cvc5/webservice), or in
  your browser (cvc5 in WebAssembly, no server).
- **Prove** (`Ctrl/⌘ + Shift + Enter`): a proof in CPC, Alethe or DOT, checked by Ethos, Logos and
  Carcara on the web service.
- **Examples**: those of [cvc5](https://github.com/cvc5/cvc5/tree/main/examples/api), with their
  C++, Python, Java and C versions.
- **Links**: `#code=…` holds the problem itself, so it never expires. `#example=smtlib/sets.smt2`
  opens an example. Links of the previous app (`#examples/smt-lib/sets`, `#temp_…`) still work.

## Develop

```sh
npm install
npm run wasm     # once: cvc5 in WebAssembly, into wasm/
npm start        # http://localhost:4200/
```

`npm start` forwards `/cvc5services` to a local web service on port 8090: in a clone of
[cvc5/webservice](https://github.com/cvc5/webservice), run `scripts/run-local.sh`.

```sh
npm test         # unit tests
npm run e2e      # end-to-end tests (needs the local web service)
```

## Publish

```sh
npm run build    # builds into ../app, which GitHub Pages serves
```

Commit `app/` with the source. The address of the web service is in `public/environment.js`
(`app/environment.js` once built); it can change without a rebuild.

Other versions of cvc5:

```sh
CVC5_VERSION=1.4.1 npm run wasm                       # cvc5 in the browser
cp ../../webservice/src/main/resources/cvcArguments.json public/cvc5/options.json
```

`options.json` is the list of options shown when the web service cannot be reached.

## Code

| Folder           | What                                                                           |
| ---------------- | ------------------------------------------------------------------------------ |
| `src/app/core`   | Solving, proofs, options, links; the output of cvc5 read as answers and models |
| `src/app/editor` | Monaco, with SMT-LIB highlighting, completion and hovers                       |
| `src/app/panels` | Examples, Output, Proof and Options                                            |
| `public/cvc5`    | `runner.js` runs `cvc5.wasm` in a Web Worker                                   |
| `e2e`            | Playwright tests                                                               |

Monaco keeps its own copy of DOMPurify; `scripts/latest-dompurify.mjs` replaces it with the newer
one of `package.json` after `npm install`.

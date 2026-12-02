#!/usr/bin/env bash
#
# Checks that the checkers in WebAssembly (wasm/checkers/) give the verdicts of the native
# checkers. For each SMT-LIB example of cvc5, native cvc5 makes a CPC and an Alethe proof; the
# native and the WebAssembly checker each check it; their last lines must be the same.
#
#   scripts/compare-checkers.sh
#   TOOLS=~/cvc5-webservice/tools scripts/compare-checkers.sh
#
#   combination ethos:   native=[correct] wasm=[correct] SAME
#   bags logos:          native=[Error: failed to parse ...] wasm=[Error: failed to parse ...] SAME
#   datatypes cpc:       no proof
#   ...
#   33 SAME, 0 DIFF
#
# TOOLS is a folder of the cvc5 web service (scripts/install-tools.sh there): bin/{cvc5,ethos,
# logos,kairos,carcara}, cpc/ and carcara/rewrites.eo. The examples are those the app shows, from
# examples/api/smtlib of cvc5 (branch main), downloaded into .cache/examples. Needs node.

set -uo pipefail

APP=$(cd "$(dirname "$0")/.." && pwd)
TOOLS=${TOOLS:-$HOME/cvc5-webservice/tools}
WORK="$APP/.cache/compare"
EXAMPLES="$APP/.cache/examples"
[ -x "$TOOLS/bin/cvc5" ] || { echo "error: no cvc5 in $TOOLS/bin; set TOOLS" >&2; exit 1; }
if [ ! -d "$EXAMPLES" ]; then
  mkdir -p "$EXAMPLES"
  curl --fail --location --silent --show-error https://github.com/cvc5/cvc5/archive/refs/heads/main.tar.gz \
    | tar -xz -C "$EXAMPLES" --strip-components 4 cvc5-main/examples/api/smtlib \
    || { rm -rf "$EXAMPLES"; echo "error: the examples of cvc5 could not be downloaded" >&2; exit 1; }
fi

# A time limit, in seconds; macOS has no timeout(1).
limit() { local seconds=$1; shift; perl -e 'alarm shift; exec @ARGV' "$seconds" "$@"; }
# The verdict: the last line printed, without the exit line of run-checker.mjs.
last() { grep -v '^\[exit' | grep -v '^[[:space:]]*$' | tail -1 | cut -c1-60; }
wasm() { limit 60 node "$APP/scripts/run-checker.mjs" "$@" 2>&1 | last; }

same=0 diff=0
compare() {
  local label=$1 native=$2 wasm=$3
  if [ "$native" = "$wasm" ]; then same=$((same + 1)) result=SAME; else diff=$((diff + 1)) result=DIFF; fi
  echo "$label: native=[$native] wasm=[$wasm] $result"
}

for problem in "$EXAMPLES"/*.smt2; do
  name=$(basename "$problem" .smt2) dir="$WORK/$name"
  mkdir -p "$dir"
  # The checkers do not know define-const (as on the web service).
  sed 's/(define-const \([^ ()]*\) /(define-fun \1 () /g' "$problem" > "$dir/problem.smt2"
  for format in cpc alethe; do
    # The options of the web service for each format (src/app/core/proofs.ts, PROOF_OPTIONS).
    option=$([ $format = cpc ] && echo --dag-thresh=0 || echo --proof-granularity=dsl-rewrite)
    # The first proof: the lines between "unsat" "(" and ")".
    limit 20 "$TOOLS/bin/cvc5" --incremental --produce-models $option --dump-proofs \
      --proof-format-mode=$format "$problem" 2>/dev/null \
      | awk 'f==0 && $0=="unsat" {getline; if ($0=="(") {f=1; next}} f==1 && $0==")" {f=2} f==1' \
      > "$dir/proof.$format"
    if [ ! -s "$dir/proof.$format" ]; then
      echo "$name $format: no proof"
      continue
    fi
    if [ $format = cpc ]; then
      printf '(include "%s/cpc/Cpc.eo")\n(include "%s/cpc/expert/CpcExpert.eo")\n' "$TOOLS" "$TOOLS" \
        | cat - "$dir/proof.cpc" > "$dir/native.eo"
      printf '(include "/cpc/Cpc.eo")\n(include "/cpc/expert/CpcExpert.eo")\n' \
        | cat - "$dir/proof.cpc" > "$dir/wasm.eo"
      compare "$name ethos" \
        "$(limit 60 "$TOOLS/bin/ethos" --require-proof-of-false "$dir/native.eo" 2>&1 | last)" \
        "$(wasm ethos /proof.eo="$dir/wasm.eo" -- --require-proof-of-false /proof.eo)"
      for checker in logos kairos; do
        compare "$name $checker" \
          "$(limit 60 "$TOOLS/bin/$checker" "$dir/proof.cpc" 2>&1 | last)" \
          "$(wasm $checker /proof.cpc="$dir/proof.cpc" -- /proof.cpc)"
      done
    else
      flags=(check --allow-int-real-subtyping --expand-let-bindings --ignore-unknown-rules --rare-file)
      compare "$name carcara" \
        "$(limit 60 "$TOOLS/bin/carcara" "${flags[@]}" "$TOOLS/carcara/rewrites.eo" \
          "$dir/proof.alethe" "$dir/problem.smt2" 2>&1 | last)" \
        "$(wasm carcara /proof.alethe="$dir/proof.alethe" /problem.smt2="$dir/problem.smt2" -- \
          "${flags[@]}" /rewrites.eo /proof.alethe /problem.smt2)"
    fi
  done
done
echo "$same SAME, $diff DIFF"
[ "$diff" -eq 0 ]

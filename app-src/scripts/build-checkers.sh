#!/usr/bin/env bash
#
# Builds the checkers of cvc5's proofs for WebAssembly, into wasm/checkers/:
#
#   ethos.js   ethos.wasm     checks CPC proofs; the signature of cvc5 is inside, in /cpc
#   carcara.js carcara.wasm   checks Alethe proofs; cvc5's rewrite rules are inside, in /rewrites.eo
#   logos.js   logos.wasm     checks CPC proofs; verified in Lean
#   versions.json             what was built
#
# The build copies them to ../app/cvc5/checkers/, where the app runs them in your browser.
#
#   scripts/build-checkers.sh                 # all three
#   scripts/build-checkers.sh ethos carcara   # some
#
# Same commits as the web service: those that cvc5 1.4.2 pins in
# contrib/get-{ethos,carcara,logos}-checker.
#
# Needs: git, curl, make, m4, cargo (Rust, with rustup), and elan (Lean). Emscripten is
# installed into .cache/emsdk. It is version 6.0.3, the last one whose installer runs on
# Python 3.9 (macOS); set EMSDK_VERSION for another one.

set -euo pipefail

APP=$(cd "$(dirname "$0")/.." && pwd)
CACHE="$APP/.cache"
OUT="$APP/wasm/checkers"
SRC="$CACHE/src"
DEPS="$CACHE/wasm-deps"   # GMP for WebAssembly

CVC5_VERSION=1.4.2
ETHOS_COMMIT=08e4aa40c4f8a6e00833f10e8d8985777e424027
CARCARA_COMMIT=394edbb15ba95c47893f1d821fddde7e016af178
LOGOS_COMMIT=a4ab2f8deada090d96178ee9da22a47b5c834e33
GMP_VERSION=6.3.0
EMSDK_VERSION=${EMSDK_VERSION:-6.0.3}

# One way to run every checker (see public/cvc5/checker.js): a function createChecker(Module)
# for a Web Worker; the worker writes the proof into Module.FS, then calls Module.callMain.
# The stack comes first in memory, so that a stack overflow traps instead of overwriting data.
LINK=(-O3 -sMODULARIZE=1 -sEXPORT_NAME=createChecker -sENVIRONMENT=worker -sINVOKE_RUN=0
  -sEXIT_RUNTIME=1 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sMAXIMUM_MEMORY=4GB -sSTACK_SIZE=16MB
  -Wl,--stack-first -sEXPORTED_RUNTIME_METHODS=FS,callMain)

die() { echo "error: $*" >&2; exit 1; }
step() { echo; echo "=== $*"; }
download() { echo "downloading $1"; curl --fail --location --silent --show-error -o "$2" "$1"; }
cores() { getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4; }
# Paths of this machine stay out of the binaries (file names in messages of C++ and Rust).
NO_PATHS="-ffile-prefix-map=$HOME=~"

# Downloads a GitHub repository at a commit into .cache/src/<name>.
fetch() {
  local name=$1 repo=$2 commit=$3
  if [ "$(cat "$SRC/$name/.commit" 2>/dev/null)" != "$commit" ]; then
    rm -rf "${SRC:?}/$name" && mkdir -p "$SRC/$name"
    download "https://github.com/$repo/archive/$commit.tar.gz" "$CACHE/$name.tgz"
    tar -xzf "$CACHE/$name.tgz" -C "$SRC/$name" --strip-components 1
    rm "$CACHE/$name.tgz"
    echo "$commit" > "$SRC/$name/.commit"
  fi
}

emsdk() {
  if [ ! -d "$CACHE/emsdk" ]; then
    git clone --quiet https://github.com/emscripten-core/emsdk.git "$CACHE/emsdk"
  fi
  if [ "$(cat "$CACHE/emsdk/.installed" 2>/dev/null)" != "$EMSDK_VERSION" ]; then
    step "Emscripten $EMSDK_VERSION"
    (cd "$CACHE/emsdk" && git fetch --quiet --tags && git checkout --quiet "$EMSDK_VERSION" \
      && ./emsdk install "$EMSDK_VERSION" && ./emsdk activate "$EMSDK_VERSION" >/dev/null)
    echo "$EMSDK_VERSION" > "$CACHE/emsdk/.installed"
  fi
  # shellcheck disable=SC1091
  source "$CACHE/emsdk/emsdk_env.sh" >/dev/null 2>&1
  command -v emcc >/dev/null || die "emcc is not available"
}

gmp() {
  [ -f "$DEPS/lib/libgmp.a" ] && return
  step "GMP $GMP_VERSION"
  mkdir -p "$SRC"
  download "https://ftp.gnu.org/gnu/gmp/gmp-$GMP_VERSION.tar.bz2" "$CACHE/gmp.tar.bz2"
  rm -rf "$SRC/gmp" && mkdir -p "$SRC/gmp"
  tar -xjf "$CACHE/gmp.tar.bz2" -C "$SRC/gmp" --strip-components 1 && rm "$CACHE/gmp.tar.bz2"
  # Plain C, no assembly; the helper programs of the build run on this machine.
  (cd "$SRC/gmp" && CC_FOR_BUILD=cc emconfigure ./configure --host=none --disable-assembly \
    --enable-cxx --disable-shared --prefix="$DEPS" CFLAGS="-O3" CXXFLAGS="-O3" >/dev/null \
    && emmake make -j"$(cores)" >/dev/null && emmake make install >/dev/null)
}

# The CPC signature of cvc5, which Ethos reads.
cpc() {
  [ "$(cat "$CACHE/cpc/.version" 2>/dev/null)" = "$CVC5_VERSION" ] && return
  step "CPC signature of cvc5 $CVC5_VERSION"
  download "https://github.com/cvc5/cvc5/archive/refs/tags/cvc5-$CVC5_VERSION.tar.gz" "$CACHE/cvc5.tgz"
  rm -rf "$CACHE/cpc" "$CACHE/cvc5-src" && mkdir -p "$CACHE/cvc5-src"
  tar -xzf "$CACHE/cvc5.tgz" -C "$CACHE/cvc5-src" --strip-components 1 "cvc5-cvc5-$CVC5_VERSION/proofs/eo/cpc"
  mv "$CACHE/cvc5-src/proofs/eo/cpc" "$CACHE/cpc" && rm -rf "$CACHE/cvc5-src" "$CACHE/cvc5.tgz"
  echo "$CVC5_VERSION" > "$CACHE/cpc/.version"
}

ethos() {
  step "Ethos ${ETHOS_COMMIT:0:7}"
  gmp
  cpc
  fetch ethos cvc5/ethos "$ETHOS_COMMIT"
  local build="$SRC/ethos/build-wasm"
  emcmake cmake -S "$SRC/ethos" -B "$build" -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_FLAGS="$NO_PATHS" \
    -DGMP_INCLUDE_DIR="$DEPS/include" -DGMP_LIBRARIES="$DEPS/lib/libgmp.a" \
    -DCMAKE_EXE_LINKER_FLAGS="${LINK[*]} --embed-file $CACHE/cpc@/cpc" >/dev/null
  cmake --build "$build" --target ethos -j"$(cores)" >/dev/null
  cp "$build/src/ethos.js" "$build/src/ethos.wasm" "$OUT/"
}

# emcc for cargo. rug (big numbers) links our GMP through gmp-mpfr-sys, whose build
# compiles a program X.exe and runs it to read the settings of GMP: X.exe runs in Node.
emcc_for_cargo() {
  cat > "$CACHE/emcc-for-cargo" <<EOF
#!/usr/bin/env bash
args=() out=""
while [ \$# -gt 0 ]; do
  if [ "\$1" = "-o" ]; then out=\$2; shift 2; else args+=("\$1"); shift; fi
done
case "\$out" in
  *.exe)
    emcc -I"$DEPS/include" -L"$DEPS/lib" "\${args[@]}" -sENVIRONMENT=node -sNODERAWFS=1 -o "\${out%.exe}.js" || exit 1
    printf '#!/bin/sh\nexec node "%s" "\$@"\n' "\$(cd "\$(dirname "\$out")" && pwd)/\$(basename "\${out%.exe}.js")" > "\$out"
    chmod +x "\$out" ;;
  "") exec emcc -I"$DEPS/include" "\${args[@]}" ;;
  *) exec emcc -I"$DEPS/include" -L"$DEPS/lib" "\${args[@]}" -o "\$out" ;;
esac
EOF
  chmod +x "$CACHE/emcc-for-cargo"
}

carcara() {
  step "Carcara ${CARCARA_COMMIT:0:7}"
  gmp
  fetch carcara ufmg-smite/carcara "$CARCARA_COMMIT"
  local dir="$SRC/carcara"
  # rug, without building GMP: gmp-mpfr-sys can only build it for this machine
  grep -q 'use-system-libs' "$dir/carcara/Cargo.toml" || sed -i.bak \
    's/^\[dependencies\]$/[dependencies]\ngmp-mpfr-sys = { version = "1.6", default-features = false, features = ["use-system-libs", "force-cross"] }/' \
    "$dir/carcara/Cargo.toml"
  emcc_for_cargo
  local toolchain
  toolchain=$(sed -n 's/^channel *= *"\(.*\)"/\1/p' "$dir/rust-toolchain.toml")
  rustup target add wasm32-unknown-emscripten --toolchain "$toolchain" >/dev/null
  local flags="-L native=$DEPS/lib --remap-path-prefix=$HOME=~"
  for flag in "${LINK[@]}" --embed-file "$dir/rewrites.eo@/rewrites.eo"; do
    flags="$flags -C link-arg=$flag"
  done
  (cd "$dir" && CC="$CACHE/emcc-for-cargo" RUSTFLAGS="$flags" \
    cargo build --release --target wasm32-unknown-emscripten --bin carcara)
  cp "$dir/target/wasm32-unknown-emscripten/release/carcara.js" \
    "$dir/target/wasm32-unknown-emscripten/release/carcara.wasm" "$OUT/"
}

# --- Logos ------------------------------------------------------------------------
# Lean compiles Logos to C. Lean has no WebAssembly release, so this builds what that C
# needs: the runtime of Lean (C++, from the Lean repository at the same version), libuv
# (as Lean does for WebAssembly), and the C of the library modules Logos imports, which
# the Lean of the toolchain writes from the sources it ships.

logos() {
  step "Logos ${LOGOS_COMMIT:0:7}"
  command -v lake >/dev/null || die "'lake' is required: install elan, https://github.com/leanprover/elan"
  gmp
  fetch logos cvc5/logos "$LOGOS_COMMIT"
  local dir="$SRC/logos" work="$CACHE/logos-wasm"
  echo "Logos in C (Lean compiles it; takes a few minutes the first time)"
  (cd "$dir" && bash scripts/build.sh logos >/dev/null)
  LEAN=$(cd "$dir" && lean --print-prefix)
  LEAN_VERSION=$(sed 's/.*:v//' "$dir/lean-toolchain")
  mkdir -p "$work/c" "$work/obj" "$work/rt" "$work/inc/lean"
  lean_source
  libuv
  lean_runtime "$work"
  lean_library "$dir" "$work"

  echo "linking"
  (cd "$work" && ls obj/*.o > objects.txt && em++ "${LINK[@]}" -fwasm-exceptions $(cat objects.txt) rt/*.o \
    "$SRC/libuv/build-wasm/libuv.a" "$DEPS/lib/libgmp.a" -o logos.js 2> link.log) \
    || { cat "$work/link.log"; die "linking Logos failed"; }
  cp "$work/logos.js" "$work/logos.wasm" "$OUT/"
}

# The runtime of Lean, at the version of the toolchain: only src/runtime and src/include.
lean_source() {
  local lean="$SRC/lean4"
  if [ "$(cat "$lean/.version" 2>/dev/null)" != "$LEAN_VERSION" ]; then
    rm -rf "$lean"
    git clone --quiet --depth 1 --branch "v$LEAN_VERSION" --filter=blob:none --sparse \
      https://github.com/leanprover/lean4.git "$lean"
    (cd "$lean" && git sparse-checkout set --no-cone /src/runtime/ /src/include/ /src/util/ /src/CMakeLists.txt)
    echo "$LEAN_VERSION" > "$lean/.version"
  fi
  # Two stubs of Lean 4.34 for WebAssembly do not match their declarations.
  sed -i.bak 's/^extern "C" LEAN_EXPORT lean_obj_res lean_uv_event_loop_alive() {$/extern "C" LEAN_EXPORT uint8_t lean_uv_event_loop_alive() {/;
    s/    return io_result_mk_error("lean_uv_event_loop_alive is not supported");/    return 0;/' \
    "$lean/src/runtime/uv/event_loop.cpp"
  sed -i.bak 's/^extern "C" LEAN_EXPORT lean_obj_res lean_uv_os_get_group() {$/extern "C" LEAN_EXPORT lean_obj_res lean_uv_os_get_group(uint64_t gid) {/' \
    "$lean/src/runtime/uv/system.cpp"
}

# libuv, which the runtime of Lean includes, with the patch of Lean for WebAssembly.
libuv() {
  local version
  version=$(grep -A4 'GIT_REPOSITORY https://github.com/libuv/libuv' "$SRC/lean4/src/CMakeLists.txt" \
    | sed -n 's/.*GIT_TAG *\(v[0-9.]*\).*/\1/p')
  [ -n "$version" ] || die "no libuv version in the CMakeLists.txt of Lean"
  [ -f "$SRC/libuv/build-wasm/libuv.a" ] && [ "$(cat "$SRC/libuv/.commit" 2>/dev/null)" = "$version" ] && return
  echo "libuv $version"
  fetch libuv libuv/libuv "$version"
  python3 - "$SRC/libuv/CMakeLists.txt" <<'EOF'
import sys
path = sys.argv[1]
text = open(path).read()
anchor = 'if(CMAKE_SYSTEM_NAME STREQUAL "Linux")\n'
if "no-proctitle.c)" not in text:
    text = text.replace(anchor, 'if(CMAKE_SYSTEM_NAME STREQUAL "Emscripten")\n  list(APPEND uv_sources\n'
                        '       src/unix/no-proctitle.c)\nendif()\n\n' + anchor, 1)
    open(path, "w").write(text)
EOF
  emcmake cmake -S "$SRC/libuv" -B "$SRC/libuv/build-wasm" -DCMAKE_BUILD_TYPE=Release -DLIBUV_BUILD_TESTS=OFF \
    -DLIBUV_BUILD_SHARED=OFF -DCMAKE_C_FLAGS="-O3 -fwasm-exceptions" >/dev/null 2>&1
  cmake --build "$SRC/libuv/build-wasm" -j"$(cores)" >/dev/null
}

lean_runtime() {
  local work=$1 src="$SRC/lean4/src"
  echo "runtime of Lean $LEAN_VERSION"
  cp "$LEAN/include/lean/version.h" "$work/inc/lean/"
  printf '#pragma once\n#include <lean/version.h>\n#define LEAN_IS_STAGE0 0\n' > "$work/inc/lean/config.h"
  printf '#pragma once\n#define LEAN_GITHASH ""\n' > "$work/inc/githash.h"
  # One thread, no mimalloc, big numbers with GMP.
  export RT_FLAGS="$NO_PATHS -std=c++20 -O3 -DNDEBUG -DLEAN_EMSCRIPTEN -DLEAN_USE_GMP -fwasm-exceptions -I$work/inc
    -I$src/include -I$src -I$DEPS/include -I$SRC/libuv/include" RT_SRC="$src/runtime" RT_OUT="$work/rt"
  sed -n '/set(/,/^)/p' "$src/runtime/CMakeLists.txt" | grep '\.cpp' | tr -d ' ' \
    | xargs -P "$(cores)" -n 1 bash -c 'o="$RT_OUT/$(echo "$0" | tr / _).o";
      [ "$o" -nt "$RT_SRC/$0" ] || em++ $RT_FLAGS -c "$RT_SRC/$0" -o "$o" || exit 255'
}

# The C of the library modules Logos needs, written by the Lean of the toolchain, then compiled.
lean_library() {
  local dir=$1 work=$2 ir="$1/.lake/build/ir"
  local file
  for file in $(cd "$ir" && find . -name '*.c'); do
    file=${file#./}
    cp "$ir/$file" "$work/c/$(echo "${file%.c}" | tr / .).c"
  done
  # Roots: what the modules of Logos import from Lean's library; then everything they import.
  sed -n 's|^// Imports: ||p' "$work"/c/*.c | tr ' ' '\n' | grep -E '^(Init|Std|Lean)(\.|$)' | sort -u \
    > "$work/roots.txt"
  python3 - "$LEAN/src/lean" Init $(cat "$work/roots.txt") > "$work/modules.txt" <<'EOF'
import os, re, sys
src, todo = sys.argv[1], sys.argv[2:]
IMPORT = re.compile(r"^(?:public\s+)?(?:meta\s+)?import\s+(?:all\s+)?(.+)$")
def imports(module):
    with open(os.path.join(src, *module.split(".")) + ".lean", encoding="utf-8") as f:
        text = re.sub(r"/-.*?-/", "", f.read(), flags=re.S)
    found, prelude = [], False
    for line in text.splitlines():
        line = line.split("--")[0].strip()
        if line == "module" or not line:
            continue
        if line.startswith("prelude"):
            prelude = True
            continue
        match = IMPORT.match(line)
        if not match:
            break
        found += match.group(1).split()
    return found if prelude else found + ["Init"]
seen = set()
while todo:
    module = todo.pop()
    if module not in seen:
        seen.add(module)
        todo += imports(module)
print("\n".join(sorted(seen)))
EOF
  echo "C of $(wc -l < "$work/modules.txt" | tr -d ' ') modules of Lean's library"
  export LEAN WORK="$work"
  xargs -P "$(cores)" -n 1 bash -c 'c="$WORK/c/$0.c"; [ -s "$c" ] && exit 0;
    "$LEAN/bin/lean" -R "$LEAN/src/lean" -Dinterpreter.prefer_native=false \
      -c "$c" "$LEAN/src/lean/$(echo "$0" | tr . /).lean" > /dev/null || { rm -f "$c"; exit 255; }' \
    < "$work/modules.txt"
  echo "compiling $(ls "$work"/c/*.c | wc -l | tr -d ' ') C files"
  export CC_FLAGS="$NO_PATHS -O3 -DNDEBUG -DLEAN_EMSCRIPTEN -ffp-contract=off -fwasm-exceptions -w -I$work/inc
    -I$SRC/lean4/src/include"
  (cd "$work/c" && ls ./*.c) | sed 's|^\./||; s|\.c$||' | xargs -P "$(cores)" -n 1 bash -c \
    'o="$WORK/obj/$0.o"; [ "$o" -nt "$WORK/c/$0.c" ] || emcc $CC_FLAGS -c "$WORK/c/$0.c" -o "$o" || exit 255'
}

versions() {
  cat > "$OUT/versions.json" <<EOF
{
  "cvc5": "$CVC5_VERSION",
  "ethos": "$ETHOS_COMMIT",
  "carcara": "$CARCARA_COMMIT",
  "logos": "$LOGOS_COMMIT"
}
EOF
}

mkdir -p "$CACHE" "$SRC" "$OUT"
emsdk
for checker in "${@:-ethos carcara logos}"; do
  for name in $checker; do
    case "$name" in
      ethos | carcara | logos) "$name" ;;
      *) die "unknown checker: $name" ;;
    esac
  done
done
versions
ls -l "$OUT"

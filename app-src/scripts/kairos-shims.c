// For Kairos in WebAssembly (scripts/build-checkers.sh, kairos): two functions of Lean's library
// that the C of KairosMain calls, from a module the checker does not link, Lean.Shell. Lean
// compiled KairosMain with all of Lean imported (for derive_open), and reused these
// specializations of IO.eprintln of Lean.Shell instead of making its own. Copied from the C
// that Lean 4.36.0 writes for Lean.Shell.
#include <lean/lean.h>

lean_object* lean_get_stderr();

// IO.eprint s: the putStr of the standard error (field 4 of IO.FS.Stream).
LEAN_EXPORT lean_object* l_IO_eprint___at___00__private_Lean_Shell_0__Lean_ShellOptions_process_spec__0(
    lean_object* s) {
  lean_object* err = lean_get_stderr();
  lean_object* put = lean_ctor_get(err, 4);
  lean_inc_ref(put);
  lean_dec_ref(err);
  return lean_apply_2(put, s, lean_box(0));
}

// IO.eprintln s: IO.eprint of s and a new line.
LEAN_EXPORT lean_object* l_IO_eprintln___at___00__private_Lean_Shell_0__Lean_shellMain_spec__0(
    lean_object* s) {
  return l_IO_eprint___at___00__private_Lean_Shell_0__Lean_ShellOptions_process_spec__0(
      lean_string_push(s, 10));
}

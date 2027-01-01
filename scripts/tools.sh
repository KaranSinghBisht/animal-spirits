# Read by the other two scripts. This program needs newer tools than many machines find first, and older ones fail in odd ways.
stop() { echo "$1" >&2; exit 1; }

need_solana() {
  found=$(solana --version 2>/dev/null | awk '{ print $2 }') || found=
  echo "$found" | awk -F. '{ exit !($1 > 4 || ($1 == 4 && $2 >= 3)) }' || stop "Solana CLI 4.3 or newer has to come first on PATH. This is ${found:-missing}"
}

need_anchor() {
  cargo +stable --version >/dev/null 2>&1 || stop "Rustup's cargo has to come first on PATH. This is $(command -v cargo || echo missing)"
  found=$(anchor --version 2>/dev/null | awk '{ print $2 }') || found=
  [ "$found" = 1.0.2 ] || stop "Anchor 1.0.2 has to come first on PATH. This is ${found:-missing}"
}

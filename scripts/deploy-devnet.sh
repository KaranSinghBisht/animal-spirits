#!/bin/sh
# Devnet only. Uploads the built program, resuming from its buffer when the public RPC drops writes.
# Adapted from Sunhoard's deploy script. Run scripts/build.sh first.
set -eu
cd "$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
admin="${ADMIN_KEY:?set ADMIN_KEY to the deployer keypair file}"
program_key="${PROGRAM_KEY:?set PROGRAM_KEY to the program keypair file}"
url="${BASE_RPC:-https://api.devnet.solana.com}"
binary=target/deploy/animal_spirits.so
room=560000

mkdir -p .secrets
digest=$(shasum -a 256 "$binary" | cut -c1-12)
buffer=.secrets/buffer-$digest.json
[ -f "$buffer" ] || solana-keygen new --no-bip39-passphrase --silent --force -o "$buffer" >/dev/null
chmod 600 "$buffer"

first=""
solana program show "$(solana-keygen pubkey "$program_key")" --url "$url" >/dev/null 2>&1 || first="--max-len $room"

for pass in 1 2 3 4 5 6 7 8; do
  echo "upload pass $pass"
  # shellcheck disable=SC2086
  if solana program deploy --url "$url" -k "$admin" --fee-payer "$admin" --upgrade-authority "$admin" \
    --buffer "$buffer" --program-id "$program_key" $first --max-sign-attempts 60 "$binary" >.secrets/deploy.log 2>&1; then
    grep '^Program Id' .secrets/deploy.log
    rm -f "$buffer"
    exit 0
  fi
  grep -m1 '^Error' .secrets/deploy.log || true
  sleep 8
done
echo "the upload did not finish; run this again to resume" >&2
exit 1

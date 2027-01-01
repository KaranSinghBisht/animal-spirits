#!/bin/sh
# Uploads the built program, resuming from its buffer when the public RPC drops writes. Run scripts/build.sh first.
#   ADMIN_KEY=... PROGRAM_KEY=... scripts/deploy.sh devnet
#   ADMIN_KEY=... PROGRAM_KEY=... scripts/deploy.sh mainnet    real SOL: it shows the price and waits for a typed yes
#   CHECK=1 before either                                      only checks and shows the price
# Adapted from Sunhoard's deploy script.
set -eu
cd "$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
. scripts/tools.sh

network="${1:-}"
case "$network" in
  devnet) usual=https://api.devnet.solana.com genesis=EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG ;;
  mainnet) usual=https://api.mainnet-beta.solana.com genesis=5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d ;;
  *) stop "say where: scripts/deploy.sh devnet, or scripts/deploy.sh mainnet" ;;
esac
admin="${ADMIN_KEY:?set ADMIN_KEY to the deployer keypair file}"
program_key="${PROGRAM_KEY:?set PROGRAM_KEY to the program keypair file}"
url="${BASE_RPC:-$usual}"
# Millionths of a lamport for each unit of work, so that a busy network still takes the upload. About 0.0001 SOL in all.
tip="${TIP:-50000}"
binary=target/deploy/animal_spirits.so

lamports() { solana rent "$1" --lamports --url "$url" 2>/dev/null | awk '/minimum/ { print $3 }'; }
balance() { solana balance "$1" --lamports --url "$url" | awk '{ print $1 }'; }
# True once the program on the network is this very build, whatever the upload said about it.
landed() { solana program dump "$program" .secrets/landed.so --url "$url" >/dev/null 2>&1 && cmp -s .secrets/landed.so "$binary"; }
sol() { awk -v lamports="$1" 'BEGIN { printf "%.4f", lamports / 1e9 }'; }

need_solana
[ -f "$binary" ] || stop "there is no $binary. Run scripts/build.sh"
newer=$(find programs/*/src programs/*/Cargo.toml Cargo.toml Cargo.lock -type f -newer "$binary" | head -1)
[ -z "$newer" ] || stop "$newer is newer than the build. Run scripts/build.sh"
[ "$(solana genesis-hash --url "$url")" = "$genesis" ] || stop "$url is not $network"
program=$(solana-keygen pubkey "$program_key")
grep -q "\"$program\"" client/src/gen/deployed.json || stop "client/src/gen/deployed.json has another program than $program_key"
grep -q "declare_id!(\"$program\")" programs/animal-spirits/src/lib.rs || stop "declare_id! has another program than $program_key"

mkdir -p .secrets
if landed; then
  echo "$network already has this build at $program"
  exit 0
fi
# An upload that was cut short left its SOL here, and goes on from there.
buffer=.secrets/buffer-$network-$(shasum -a 256 "$binary" | cut -c1-12).json
waiting=0
[ ! -f "$buffer" ] || waiting=$(balance "$(solana-keygen pubkey "$buffer")")

size=$(wc -c <"$binary" | tr -d ' ')
rent=$(lamports $((size + 45)))
small=$(lamports 36)
held=$(balance "$(solana-keygen pubkey "$admin")")
[ -n "$rent" ] && [ -n "$small" ] && [ -n "$held" ] && [ -n "$waiting" ] || stop "$url didn't say what it costs. Try again"
# About a thousand bytes fit in a transaction, and each costs 5,000 lamports to sign. Doubled, for the ones sent twice.
fees=$((size / 1000 * 5000 * 2))
need=$((rent + small + fees))
if solana program show "$program" --url "$url" >/dev/null 2>&1; then
  echo "$network: replaces $program with $size bytes. It needs $(sol "$need") SOL for the upload, and most of it comes back."
else
  echo "$network: a new program, $program, $size bytes. It costs about $(sol "$need") SOL, and $(sol "$rent") of it comes back only if the program is closed."
fi
if [ "$waiting" -gt 0 ]; then
  need=$((need > waiting ? need - waiting : 0))
  echo "$(sol "$waiting") SOL of it is already in an unfinished upload, so $(sol "$need") SOL is left to pay."
fi
echo "$(solana-keygen pubkey "$admin") holds $(sol "$held") SOL."
[ "$held" -ge "$need" ] || stop "it needs $(sol $((need - held))) SOL more"
[ -z "${CHECK:-}" ] || exit 0
if [ "$network" = mainnet ]; then
  printf 'This spends real SOL. Type mainnet to go on: '
  read -r answer || answer=
  [ "$answer" = mainnet ] || stop "nothing was sent"
fi

[ -f "$buffer" ] || solana-keygen new --no-bip39-passphrase --silent --force -o "$buffer" >/dev/null
chmod 600 "$buffer"
echo "If this stops halfway, run it again. Or take the SOL back out of the unfinished upload:"
echo "  solana program close $(solana-keygen pubkey "$buffer") -k $admin --url $url"

for pass in 1 2 3 4 5 6 7 8; do
  echo "upload pass $pass"
  if solana program deploy --url "$url" -k "$admin" --fee-payer "$admin" --upgrade-authority "$admin" \
    --buffer "$buffer" --program-id "$program_key" --with-compute-unit-price "$tip" --max-sign-attempts 60 "$binary" >.secrets/deploy.log 2>&1; then
    echo "$network has the new build at $program"
    rm -f "$buffer"
    exit 0
  fi
  grep -m1 '^Error' .secrets/deploy.log || true
  # The last step can go through although nobody heard back. Another pass would then pay for a whole new upload.
  if landed; then
    echo "It went through all the same. $network has the new build at $program"
    exit 0
  fi
  sleep 8
done
stop "The upload did not finish. Run this again to go on from where it stopped."

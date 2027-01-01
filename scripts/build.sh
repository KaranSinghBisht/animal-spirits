#!/bin/sh
# Builds the interface file and the binary, the same one for devnet and mainnet. Needs Anchor 1.0.2 and Solana's cargo build-sbf on PATH.
set -eu
cd "$(dirname "$0")/.."
. scripts/tools.sh
need_anchor
anchor idl build -o target/idl/animal_spirits.json
cargo build-sbf --arch v3 --tools-version v1.58 --manifest-path programs/animal-spirits/Cargo.toml --sbf-out-dir target/deploy
# Cargo leaves the date alone when nothing changed, and deploy.sh goes by it.
touch target/deploy/animal_spirits.so
cp target/idl/animal_spirits.json client/src/gen/animal_spirits.json

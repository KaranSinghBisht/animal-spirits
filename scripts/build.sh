#!/bin/sh
# Builds the interface file and the devnet binary. Needs Anchor 1.0.2 and Solana CLI 4.3 or newer on PATH.
set -eu
cd "$(dirname "$0")/.."
anchor idl build -o target/idl/animal_spirits.json
cargo build-sbf --arch v3 --tools-version v1.58 --manifest-path programs/animal-spirits/Cargo.toml --sbf-out-dir target/deploy
cp target/idl/animal_spirits.json client/src/gen/animal_spirits.json

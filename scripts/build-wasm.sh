#!/bin/sh
set -eu

agari=.build/agari
target=wasm32-unknown-unknown
release=.build/target/$target/release
commit=77c0cdc396ba6b026213001d53b9ee5a38196c77
version=0.2.108

mkdir -p .build/pkg
if [ ! -d "$agari" ]; then
    git clone --quiet --branch v0.27.0 --depth 1 https://github.com/agari-industries/agari.git "$agari"
fi
if [ "$(git -C "$agari" rev-parse HEAD)" != "$commit" ]; then
    echo "Unexpected agari revision in $agari (expected $commit)." >&2
    exit 1
fi

bindgen=wasm-bindgen
if [ "$(wasm-bindgen --version 2>/dev/null || true)" != "wasm-bindgen $version" ]; then
    bindgen=.build/tools/bin/wasm-bindgen
    if [ "$("$bindgen" --version 2>/dev/null || true)" != "wasm-bindgen $version" ]; then
        cargo install wasm-bindgen-cli --version "=$version" --locked --root .build/tools
    fi
fi

# Keep panic locations independent of the developer's checkout and Cargo cache.
# Cargo's encoded form also supports directory names containing spaces.
if [ -z "${RUSTFLAGS:-}${CARGO_ENCODED_RUSTFLAGS:-}" ]; then
    CARGO_ENCODED_RUSTFLAGS=$(printf '%s\037%s' "--remap-path-prefix=$PWD=/riichi" \
        "--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo")
    export CARGO_ENCODED_RUSTFLAGS
fi

cargo build --manifest-path "$agari/Cargo.toml" -p agari-wasm --release --locked \
    --target "$target" --target-dir .build/target
cargo build --manifest-path engine/Cargo.toml --release --locked \
    --target "$target" --target-dir .build/target
"$bindgen" "$release/agari_wasm.wasm" --target web --no-typescript --remove-producers-section --out-dir .build/pkg
cp "$release/riichi_settlement.wasm" .build/pkg/

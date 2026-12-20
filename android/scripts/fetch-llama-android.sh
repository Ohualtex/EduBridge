#!/usr/bin/env bash
set -euo pipefail

VERSION="b13504"
ASSET="llama-${VERSION}-bin-android-arm64.tar.gz"
URL="https://github.com/ggml-org/llama.cpp/releases/download/${VERSION}/${ASSET}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
JNI_DIR="${SCRIPT_DIR}/../app/src/main/jniLibs/arm64-v8a"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

mkdir -p "$JNI_DIR"
curl -fL "$URL" -o "$TMP_DIR/$ASSET"
tar -xzf "$TMP_DIR/$ASSET" -C "$TMP_DIR"

SRC="$TMP_DIR/llama-${VERSION}"
cp "$SRC/llama-server" "$JNI_DIR/libllama_server.so"
cp "$SRC"/libggml*.so "$SRC/libllama.so" "$SRC/libllama-common.so" "$SRC/libllama-server-impl.so" "$SRC/libmtmd.so" "$JNI_DIR/"
chmod +x "$JNI_DIR/libllama_server.so"
echo "Installed Android ARM64 llama-server binaries into $JNI_DIR"

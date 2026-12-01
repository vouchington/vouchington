#!/usr/bin/env bash
# Installs the TRIVY_VERSION release of Trivy after verifying its published checksum.
set -euo pipefail
if trivy --version 2>/dev/null | grep -q "$TRIVY_VERSION"; then
  echo "trivy $TRIVY_VERSION already installed"
  exit 0
fi
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) os="macOS"; arch="ARM64" ;;
  Darwin-x86_64) os="macOS"; arch="64bit" ;;
  Linux-aarch64|Linux-arm64) os="Linux"; arch="ARM64" ;;
  Linux-x86_64) os="Linux"; arch="64bit" ;;
  *) echo "Unsupported platform: $(uname -s)-$(uname -m)" >&2; exit 1 ;;
esac
mkdir -p "$HOME/.local/bin"
BASE_URL="https://github.com/aquasecurity/trivy/releases/download/v${TRIVY_VERSION}"
ARCHIVE="trivy_${TRIVY_VERSION}_${os}-${arch}.tar.gz"
TRIVY_ARCHIVE="${RUNNER_TEMP:-/tmp}/${ARCHIVE}"
source "$GITHUB_WORKSPACE/ci/curl-to.sh"
CHECKSUMS="${RUNNER_TEMP:-/tmp}/trivy_${TRIVY_VERSION}_checksums.txt"
# A checksum mismatch downloads the archive and checksum file once more (two attempts in total,
# #6992); a second mismatch fails naming the expected checksum and each attempt's actual.
mismatches=()
for attempt in 1 2; do
  rm -f "$TRIVY_ARCHIVE" "$CHECKSUMS"
  ci_download_to "${BASE_URL}/${ARCHIVE}" "$TRIVY_ARCHIVE"
  ci_download_to "${BASE_URL}/trivy_${TRIVY_VERSION}_checksums.txt" "$CHECKSUMS"
  EXPECTED=$(grep "${ARCHIVE}" "$CHECKSUMS" | awk '{print $1}' || true)
  if command -v sha256sum >/dev/null 2>&1; then
    ACTUAL=$(sha256sum "$TRIVY_ARCHIVE" | awk '{print $1}')
  else
    ACTUAL=$(shasum -a 256 "$TRIVY_ARCHIVE" | awk '{print $1}')
  fi
  if [ -n "$EXPECTED" ] && [ "$ACTUAL" = "$EXPECTED" ]; then
    mismatches=()
    break
  fi
  mismatches+=("attempt ${attempt}: expected '${EXPECTED}', got '${ACTUAL}'")
  echo "::warning::Trivy archive checksum mismatch (attempt ${attempt}/2): expected '${EXPECTED}', got '${ACTUAL}'" >&2
done
if [ "${#mismatches[@]}" -gt 0 ]; then
  rm -f "$TRIVY_ARCHIVE" "$CHECKSUMS"
  echo "::error::Trivy archive checksum mismatch on both attempts: ${mismatches[*]}" >&2
  exit 1
fi
tar -xzf "$TRIVY_ARCHIVE" -C "${RUNNER_TEMP:-/tmp}" trivy
mv "${RUNNER_TEMP:-/tmp}/trivy" "$HOME/.local/bin/trivy"
chmod +x "$HOME/.local/bin/trivy"
echo "$HOME/.local/bin" >> "$GITHUB_PATH"
rm -f "$TRIVY_ARCHIVE" "$CHECKSUMS"

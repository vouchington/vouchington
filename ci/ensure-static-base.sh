#!/usr/bin/env bash
if ! git cat-file -e "${BASE_SHA}^{commit}" 2>/dev/null; then
  git -c credential.https://github.com.helper="!gh auth git-credential" fetch --no-tags --depth=1 origin "$BASE_SHA"
fi

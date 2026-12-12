#!/usr/bin/env bash
set -euo pipefail

# Keep ordinary local builds offline. Set BUILD_PREVIEW=1 to reproduce Pages.
if [[ ${GITHUB_ACTIONS:-} != true && ${BUILD_PREVIEW:-} != 1 ]]; then
  exit 0
fi

# Publish a reviewed snapshot, never the moving tip of the experimental branch.
# Push the new commit to origin/experimental before updating this pin.
preview=b10511ed95644585fbfa4de06ee87712f0b29483
if ! git cat-file -e "$preview^{commit}" 2>/dev/null; then
  git fetch --no-tags --depth=1 origin "$preview"
fi

# Share the stable dependency install, but isolate webpack output and cleanup.
# The snapshot must use the same dependencies as the main app.
work=$(mktemp -d ./preview-build.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
git -C .. archive "$preview:web-app" src public tsconfig.json webpack.config.js package-lock.json | tar -x -C "$work"
if ! cmp -s package-lock.json "$work/package-lock.json"; then
  echo 'Preview and stable lockfiles differ; review dependencies before publishing.' >&2
  exit 1
fi
(
  cd "$work"
  ../node_modules/.bin/webpack --mode production
)
mv "$work/dist" dist/experimental

#!/usr/bin/env bash
set -euo pipefail
# personal-upstream-batch1.yml runs the full build for every PR to the same base.
# All callers serve Vite dev, so keep the generated inputs without bundling dist.
# Unknown build recipes and standalone runs must still build from scratch.
# Recheck trigger, environment and command before renewing this fingerprint.
shared=.github/workflows/personal-upstream-batch1.yml
if [[ "${GITHUB_EVENT_NAME:-}" == pull_request ]] &&
  echo "92400402265c7b0a914a01bde3e1dd3d1ce369985f0f6e6e8a9aa43672bb3fb3  $shared" | sha256sum --check --status &&
  node -e '
  const s = require("./package.json").scripts;
  const expected = "node scripts/build-yiyu-runtime.mjs && node scripts/build-chat-preview-css.mjs && pnpm run build:workers && vite build";
  process.exit(s.build === expected && !s.prebuild && !s.postbuild ? 0 : 1);
'; then
  node scripts/build-yiyu-runtime.mjs
  node scripts/build-chat-preview-css.mjs
  pnpm run build:workers
else
  pnpm build
fi

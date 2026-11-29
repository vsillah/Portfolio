#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 || ( "$1" != dev && "$1" != staging && "$1" != prod ) ]]; then
  echo 'Usage: run-fable5-outline-loop-with-infisical.sh <dev|staging|prod> [loop arguments...]' >&2
  exit 2
fi

selected_env="$1"
shift
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"
exec node --import tsx "$repo_root/scripts/infisical-exec.ts" \
  --env "$selected_env" --require ANTHROPIC_API_KEY -- \
  "$repo_root/agentified/scripts/run-fable5-outline-loop.sh" "$@"

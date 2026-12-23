#!/usr/bin/env bash
set -euo pipefail
environment=${1:?}
sha=${2:?}
compatible=${3:-false}
[[ "$environment" == staging || "$environment" == production ]]
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
[[ "$compatible" == true || "$compatible" == false ]]
base="/srv/rolescout/$environment"
release="$base/releases/$sha"
export ROLESCOUT_ENV_FILE="$base/runtime.env"
if [[ "$environment" == staging ]]; then export ROLESCOUT_WEB_PORT=18080; else export ROLESCOUT_WEB_PORT=8080; fi
test -r "$ROLESCOUT_ENV_FILE"
# Prevent concurrent operators from racing a release on this host.
exec 9>"$base/deploy.lock"
flock -n 9 || { echo "Another deployment is active."; exit 1; }
prefix=ghcr.io/abhiinavanand/rolescout
resolve() {
  local image="$prefix-$1:$sha" repository="$prefix-$1" digest
  docker pull "$image" >&2
  digest=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image" | grep -F "$repository@" | head -n 1)
  [[ "$digest" == "$repository@sha256:"* ]]
  printf '%s' "$digest"
}
umask 077
api=$(resolve api)
web=$(resolve web)
migration=$(resolve migration)
printf 'API_IMAGE=%s\nWEB_IMAGE=%s\nMIGRATION_IMAGE=%s\n' "$api" "$web" "$migration" > "$release/images.env"
project="rolescout-$environment"
compose() { docker compose --env-file "$1/images.env" -f "$1/compose.release.yml" -p "$project" "${@:2}"; }
compose "$release" --profile release config --quiet
# The host-owned hook must create and verify an off-host database/storage backup.
test -x "$base/backup-before-release"
"$base/backup-before-release"
# Never automatically reverse migrations.
compose "$release" --profile release run --rm --no-deps migrate
if compose "$release" up -d --wait --wait-timeout 120 api worker web &&
   curl --fail --silent --show-error --max-time 15 "http://127.0.0.1:$ROLESCOUT_WEB_PORT/api/v1/health/ready" >/dev/null; then
  ln -sfn "$release" "$base/current"
  echo "Release healthy."
else
  echo "Release health check failed. Database migration may already have applied."
  if [[ "$compatible" == true && -L "$base/current" ]]; then
    previous=$(readlink "$base/current")
    compose "$previous" up -d --wait --wait-timeout 120 api worker web
    echo "Previous compatible application restored."
  fi
  exit 1
fi

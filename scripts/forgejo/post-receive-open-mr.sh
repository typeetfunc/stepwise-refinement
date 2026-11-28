#!/usr/bin/env bash
# Forgejo server-side hook (installed by `node scripts/forgejo/forgejo.mjs setup` into
# <repo>.git/hooks/post-receive.d/zz-open-mr). For every pushed branch except main it opens
# a merge request unless one is already open. Pipeline branches get the previous step as base:
#   rfc/X -> main, event/X -> rfc/X, test/X -> event/X, feature/X -> test/X, check/X -> feature/X
# It runs in the background so the push is not delayed; log: <repo>.git/hooks/open-mr.log
set -u
CREDENTIALS="__CREDENTIALS__"
[ -r "$CREDENTIALS" ] || exit 0
cred() { sed -n "s/^$1=//p" "$CREDENTIALS" | head -1; }
URL=$(cred url); URL=${URL:-http://localhost:3000}
TOKEN=$(cred bot_token)
REPO_DIR=$(cd "$(dirname "$0")/../.." && pwd)
OWNER=$(basename "$(dirname "$REPO_DIR")")
NAME=$(basename "$REPO_DIR" .git)
LOG="$REPO_DIR/hooks/open-mr.log"
ZERO=0000000000000000000000000000000000000000

api() { curl -sS -H "Authorization: token $TOKEN" -H 'Content-Type: application/json' "$@"; }
exists() { [ "$(api -o /dev/null -w '%{http_code}' "$URL/api/v1/repos/$OWNER/$NAME/branches/$(jq -rn --arg b "$1" '$b|@uri')")" = 200 ]; }

base_for() {
  local step=${1%%/*} task=${1#*/}
  [ "$step" = "$1" ] && { echo main; return; }
  case $step in
    rfc) echo main ;; event) echo "rfc/$task" ;; test) echo "event/$task" ;;
    feature) echo "test/$task" ;; check) echo "feature/$task" ;; *) echo main ;;
  esac
}

open_mr() {
  local branch=$1 base title step task msg
  for _ in 1 2 3 4 5 6 7 8 9 10; do exists "$branch" && break; sleep 1; done
  if api "$URL/api/v1/repos/$OWNER/$NAME/pulls?state=open&limit=50" | jq -e --arg b "$branch" 'any(.[]; .head.ref == $b)' >/dev/null; then
    echo "exists: $branch"; return
  fi
  base=$(base_for "$branch")
  while [ "$base" != main ] && ! exists "$base"; do base=$(base_for "$base"); done
  step=${branch%%/*}; task=${branch#*/}
  msg=$(git --git-dir="$REPO_DIR" log -1 --format=%s "refs/heads/$branch" 2>/dev/null)
  case $step in rfc|event|test|feature|check) title="$step($task): $msg" ;; *) title="$msg" ;; esac
  # built outside $(...): macOS /bin/bash 3.2 mis-parses quotes inside command substitution
  local body payload filter='{head: $h, base: $b, title: $t, body: $body}'
  body=$(printf 'Pipeline step `%s` of task `%s`.\n\nBase `%s`: the diff shows only the changes of this step.\nOpened automatically on push.' "$step" "$task" "$base")
  payload=$(jq -n --arg h "$branch" --arg b "$base" --arg t "$title" --arg body "$body" "$filter")
  api -X POST "$URL/api/v1/repos/$OWNER/$NAME/pulls" -d "$payload" \
    | jq -r '"opened: !\(.number) \(.head.ref) -> \(.base.ref) \(.html_url // .message)"'
}

branches=()
while read -r old new ref; do
  case $ref in refs/heads/*) ;; *) continue ;; esac
  b=${ref#refs/heads/}
  [ "$b" = main ] || [ "$new" = "$ZERO" ] && continue
  [ "$old" = "$ZERO" ] || continue   # only new branches; later pushes update the existing MR
  branches+=("$b")
done
[ ${#branches[@]} -eq 0 ] && exit 0

# pipeline order, so a base is opened before its child when pushed together
order() { case ${1%%/*} in rfc) echo 1 ;; event) echo 2 ;; test) echo 3 ;; feature) echo 4 ;; check) echo 5 ;; *) echo 0 ;; esac; }
sorted=$(for b in "${branches[@]}"; do echo "$(order "$b") $b"; done | sort -n | cut -d' ' -f2-)

(
  for b in $sorted; do echo "$(date '+%F %T') $(open_mr "$b")"; done >>"$LOG" 2>&1
) </dev/null >/dev/null 2>&1 &
for b in $sorted; do echo "Forgejo: opening merge request for $b (see $URL/$OWNER/$NAME/pulls)"; done
exit 0

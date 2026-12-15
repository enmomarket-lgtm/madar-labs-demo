#!/usr/bin/env bash
# Sends the last commit of this branch to the lab's server, then updates the product there (backend/docs/DEPLOY.md).
# Run on a developer's machine, from the repository:
#
#   bash backend/deploy/ops/ship.sh <ssh host> [folder on the server]      the folder is /opt/madar-labs unless given
#
# Only committed work travels, with git: a file removed here is removed there, and what was never committed
# (.env with its passwords, the backups) stays where it is on both sides. The server needs git and Docker.
set -euo pipefail

target="${1:-}" dir="${2:-/opt/madar-labs}"
[[ -n "$target" ]] || { sed -n '5p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
[[ "$dir" =~ ^/[A-Za-z0-9._/-]+$ ]] || { echo "The folder on the server is an absolute path of letters, digits, . _ - and /." >&2; exit 2; }
cd "$(git rev-parse --show-toplevel)"
[[ -z "$(git status --porcelain --untracked-files=no)" ]] || { echo "Commit first: only committed work is sent." >&2; exit 1; }
# what runs at the lab is also kept, and seen, in the shared repository; ALLOW_UNPUSHED=1 sends it all the same
if [[ "${ALLOW_UNPUSHED:-}" != 1 && -z "$(git branch -r --contains HEAD 2>/dev/null)" ]]; then
  echo "This commit is on no branch of the shared repository yet: push it first (or run with ALLOW_UNPUSHED=1)." >&2
  exit 1
fi

ssh "$target" "command -v git >/dev/null && docker compose version >/dev/null" \
  || { echo "The server needs git and Docker with its compose plugin first (backend/docs/DEPLOY.md)." >&2; exit 1; }

echo "Sending $(git rev-parse --abbrev-ref HEAD) at $(git log -1 --format='%h %s') to $target:$dir"
# the version running until now is kept as live-prev, unless the same one is sent again: server.sh rollback goes back to it
sha="$(git rev-parse HEAD)"
ssh "$target" "git init -q --bare '$dir.git' && cur=\$(git --git-dir='$dir.git' rev-parse -q --verify refs/heads/live || true) &&
  if [ -n \"\$cur\" ] && [ \"\$cur\" != '$sha' ]; then git --git-dir='$dir.git' update-ref refs/heads/live-prev \"\$cur\"; fi"
git push -q --force "$target:$dir.git" HEAD:refs/heads/live
ssh "$target" "mkdir -p '$dir' && git --git-dir='$dir.git' --work-tree='$dir' reset -q --hard live && cd '$dir' &&
  if [ -f backend/deploy/.env ] || [ -f .env ]; then bash backend/deploy/ops/server.sh update;
  else echo 'Sent. Once, on the server: cd $dir && bash backend/deploy/ops/server.sh install <address>'; fi"

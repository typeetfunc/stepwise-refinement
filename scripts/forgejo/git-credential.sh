#!/usr/bin/env bash
# git credential helper for the local Forgejo: answers `get` with the admin user and token
# from ~/.config/forgejo-local/credentials, so no secret is stored in .git/config.
[ "$1" = get ] || exit 0
CREDENTIALS="${FORGEJO_CREDENTIALS:-$HOME/.config/forgejo-local/credentials}"
[ -r "$CREDENTIALS" ] || exit 0
echo "username=$(sed -n 's/^admin_user=//p' "$CREDENTIALS")"
echo "password=$(sed -n 's/^admin_token=//p' "$CREDENTIALS")"

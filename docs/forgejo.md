# Local Forgejo for reviews

Reviews of the pipeline branches happen in a local [Forgejo](https://forgejo.org/) instance.
Every pushed branch becomes a merge request automatically, and `/rules-from-review` pulls
the review comments from those merge requests and can answer them.

| What | Where |
|------|-------|
| Web UI | <http://localhost:3000/andrii/code-quality-playground> (listens on 127.0.0.1 only, sign-in required) |
| Server | Homebrew `forgejo`, service `brew services start\|stop\|restart forgejo` |
| Config, data | `/opt/homebrew/var/forgejo/custom/conf/app.ini`, `/opt/homebrew/var/forgejo/data/` (SQLite) |
| Logs | `/opt/homebrew/var/forgejo/log/forgejo.log`; auto-MR hook: `<repo>.git/hooks/open-mr.log` |
| Credentials | `~/.config/forgejo-local/credentials` (mode 600, never in the repo): users `andrii` (admin, you) and `claude` (bot, posts replies), passwords and API tokens |
| Git remote | `forgejo`; auth through `scripts/forgejo/git-credential.sh`, which reads the token from the credentials file |
| Pipeline config | `review:` block in `.pipeline/config.yml` |

## Merge requests are opened on push

A server-side `post-receive` hook (`scripts/forgejo/post-receive-open-mr.sh`, installed into
the Forgejo repository by `setup`) opens a merge request for every **new** branch except
`main`. Pipeline branches are stacked, so each merge request shows only its own step:

| Branch | Base |
|--------|------|
| `rfc/<task-id>` | `main` |
| `event/<task-id>` | `rfc/<task-id>` |
| `test/<task-id>` | `event/<task-id>` |
| `feature/<task-id>` | `test/<task-id>` |
| `check/<task-id>` | `feature/<task-id>` |

If the base is not on the server (not pushed, or already merged and deleted), the next one
down the chain is used, ending at `main`. Later pushes to the branch update the open merge
request. Title: `<step>(<task-id>): <subject of the head commit>`.

```bash
git push forgejo rfc/BNPL-123
```

Branches pushed before the hook existed: `node scripts/forgejo/forgejo.mjs sync-mrs`.

## Review comments for `/rules-from-review`

`.pipeline/config.yml` sets `review.command`, so step 5 runs the adapter:

```bash
node scripts/forgejo/forgejo.mjs review-comments BNPL-123
```

It collects review summaries, inline comments (file, line, diff hunk, resolved) and
conversation comments from the task's `rfc/ event/ test/ feature/` merge requests, drops the
bot's own replies, prints the normalised list (format in
`.claude/skills/rules-from-review/SKILL.md`, Step 1) and writes it to
`.pipeline/review/<task-id>.json` (git-ignored).

Replying, with `pr` and `id` from that list (posted as the `claude` bot):

```bash
node scripts/forgejo/forgejo.mjs reply 12 345 "Rule R-money-001: amounts are integer minor units. Enforced by Semgrep."
```

An inline comment gets the reply inside its own conversation; a review summary
(`id` = `review-<n>`) or a conversation comment gets a comment on the merge request that
quotes it. Forgejo's API cannot resolve conversations; resolve them in the UI.

Other commands: `list-mrs [task-id]`, `open-mr <branch>`, `comment <pr> <text|@file>`,
`comments <task-id> [--all] [--out file]` (raw, grouped by merge request). Run the script
without arguments for help.

## Setup from scratch

What was done once on this machine:

1. `brew install forgejo`; `app.ini` written with `INSTALL_LOCK = true` (no web installer),
   `HTTP_ADDR = 127.0.0.1`, registration off, sign-in required to view, SSH off, SQLite.
2. Users created with `forgejo admin user create`, tokens with
   `forgejo admin user generate-access-token`, saved to the credentials file as
   `url=`, `admin_user=`, `admin_password=`, `admin_token=`, `bot_user=`, `bot_password=`,
   `bot_token=` lines.
3. `brew services start forgejo`.
4. `node scripts/forgejo/forgejo.mjs setup`: creates the private repository
   `andrii/code-quality-playground`, gives `claude` write access, installs the hook, adds the
   `forgejo` remote with the credential helper and `push.autoSetupRemote`. Safe to re-run;
   on an empty server repository push `main` first and run it again.

Settings can be overridden with `FORGEJO_URL`, `FORGEJO_REPO`, `FORGEJO_TOKEN` (or the
variable named in `review.tokenEnv`) and `FORGEJO_ADMIN_TOKEN`.

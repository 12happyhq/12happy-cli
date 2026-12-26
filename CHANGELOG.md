# Changelog

## 0.2.1

No changes to the commands, the output or the exit codes.

- README: the CI example reads the result instead of the exit code. `npx` also exits with 1 when npm itself fails, and that no longer looks like the site being down.
- README: how to use the check from an AI coding tool.
- In the repository, not in the npm package: the [`site-check`](skills/site-check/SKILL.md) agent skill, with the files that install it in Claude Code and Gemini CLI.

## 0.2.0

- New: `npx 12happy scan` lists a project's public addresses and the outside services it depends on (Stripe, Supabase and others), offline, without sending anything.

Earlier versions: [GitHub releases](https://github.com/12happyhq/12happy-cli/releases).

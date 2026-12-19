@AGENTS.md

## Claude Code Notes

`AGENTS.md` is written for Codex tooling. Translate its Codex-specific instructions as follows:

- `sandbox_permissions="require_escalated"` → set `dangerouslyDisableSandbox: true` on the Bash call. Use it for the development commands listed in `AGENTS.md`, for Git commands that write to `.git`, and for Git commands that contact a remote.
- `fork_turns: "none"` → do not use the `fork` subagent type. Use a fresh subagent and give it the context it needs in the prompt.
- "Commentary channel" → your next message to the user.
- Use the `npm run` commands in `AGENTS.md` in both Windows and WSL. Give them a 300000 ms timeout, or 600000 ms for performance tests.
- If Git needs interactive auth, suggest that the user run the command with the `!` prefix.
- Never schedule wakeups or timers (e.g., `ScheduleWakeup`) unless the user explicitly asks; subagents and background commands already notify on completion.

## Releases

When asked to cut a release, patch an older release, or promote a prerelease to stable, read and follow the [release skill](.agents/skills/release/SKILL.md).

## Commits

- Commit or push only when the user asks.
- Write plain commit messages. Never add a `Co-Authored-By` trailer or any model-credit line.

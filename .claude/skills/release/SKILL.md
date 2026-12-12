---
name: release
description: Cthulhu Prompt release process. Use when asked to release, patch a release, or promote a prerelease to stable.
---

# Release

Daily work stays on `main`. Pushing a `v*` tag runs `.github/workflows/publish-windows.yml`, which builds Windows installers and runs `scripts/publish-release.mjs` to publish the release with notes from that version's `CHANGELOG.md` section. `0.0.x` and `x.y.0` publish as prereleases; other `x.y.z` patches publish as stable. `package.json` always holds the last released version of its branch.

## Release from main

Next version: `0.0.(x+1)` during alpha, otherwise `0.(n+1).0`.

1. On a clean, up-to-date `main`, review `git log $(git describe --tags --abbrev=0)..HEAD`.
2. Add `## X.Y.Z` to the top of `CHANGELOG.md` with these sections, omitting empty ones:
   - `### New Features` — new features, largest first. Start each entry with the feature's name in bold, then a hyphen and one short sentence addressed to the user that says what they can now do. Put how to use it and its key details in two or three indented sub-bullets, each one short sentence, e.g.

     ```markdown
     - **Standalone Notes** - You can now turn an attached note into its own note to organize your thoughts alongside your prompts.
       - Click the Separate Note button in an attached note's header.
       - Standalone notes appear as italic entries in the prompt tree.
     ```

   - `### Feature Updates` — user-facing updates to existing features, including performance improvements and removals, largest first.
   - `### Bug Fixes & Technical Changes` — one flat list of every bug fix, followed by technical changes that aren't visible in the UI.

   Write each Feature Updates and Bug Fixes & Technical Changes entry as one short sentence that plainly describes the new behavior, with no fixed leading verb, e.g. "Find no longer jumps to a match while typing." Leave out supporting detail such as every renamed label, affected screen, or migration step, and split unrelated changes into separate entries instead of joining them with "and".

   Never mention library or profile schema or file versions, their upgrades, resets or migrations, or whether earlier versions of the app can open the files, even when a commit changes them.
3. Open the new section in VS Code with `./scripts/wsl-vscode.sh CHANGELOG.md <line of ## X.Y.Z>` and stop. Do not continue until the user approves it; apply any requested edits and reopen the section in VS Code.
4. Set the version in `package.json` and both top-level `version` fields of `package-lock.json`.
5. Commit those three files as `Release vX.Y.Z`, then `git tag -a vX.Y.Z -m vX.Y.Z`.
6. `git push origin main`, then `git push origin vX.Y.Z`.
7. Watch the run with `gh run list --workflow publish-windows.yml --limit 1` and `gh run watch <id> --exit-status`, then confirm with `gh release view vX.Y.Z`.

## Patch an older release

1. Commit the fix on `main` first, unless it doesn't apply there.
2. Switch to `release/0.N`, creating it with `git switch -c release/0.N v0.N.0` if needed.
3. Cherry-pick the fix (or commit it here), then follow Release steps 2–7 with version `0.N.M`, pushing `release/0.N` instead of `main`.
4. Back on `main`, add the same `## 0.N.M` section to `CHANGELOG.md` in version order, commit it, and push.

## Promote a prerelease to stable

`gh release edit vX.Y.Z --prerelease=false --latest`

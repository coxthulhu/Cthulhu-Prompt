# Repository Guidelines

## Project Description

This repository contains Cthulhu Prompt, an Electron application that stores and helps the user to handle their AI prompts. These prompts are typically used for coding, and can be created, formatted, and organized. Ultimately, these prompts are copied out of the Cthulhu Prompt into an AI coding application like Claude Code, Codex CLI, or other online or on-device AI interfaces.

## Major Application Components

- **App Title Bar** — The custom Windows title bar holding the app icon, the Home, Settings, Mockups, and Test Screen buttons, the persisted work tabs and New Tab button, the App Updates button, and the window controls.
- **App Sidebar** — The collapsible, resizable library panel that renders the active Collection or Settings sidebar beneath a shared title header; Home, New Tab, Mockups, and Test Screen hide it.
- **Prompt Tree** — The folder-tree type component inside the App Sidebar that allows creating, reordering, and navigating to prompts/rulesets and italic standalone notes inside of a prompt/ruleset collection.
- **Home Screen** — Opens, creates, closes, and summarizes the current library.
- **New Tab Screen** — Lists library projects and collections, offers project and collection management, and opens a clicked collection in that tab, including collections already open elsewhere; each tab retains its search and scroll position.
- **Library Tab Session** — Restores each tab's collection, single prompt, and screen locations, and seeds newly opened collections from the most recently accessed collection tab or their last-closed location.
- **Prompt Collections Screen** — Manages and edits prompt collections, categories, prompts, and rulesets.
- **Single Prompt Screen** — Shows one prompt, ruleset, or standalone note full screen beside the collection sidebar, with a resizable attached note and a path and Find scoped to that entry.
- **System Settings Screen** — Configures prompt editor appearance and layout settings and displays application information.
- **Tab Collection Sidebar** — The App Sidebar collection mode beside a work tab's collection or single-prompt screen, holding the collection's title, a Show All button that returns the tab to its New Tab screen, and the prompt tree with its button bar.
- **Settings Sidebar** — The App Sidebar mode on the System Settings Screen that shows a settings tree that scrolls to each settings section and row.
- **App Updates Popup** — Shows stable releases, checks for updates, and downloads and restarts installed Windows copies to update.
- **Manage Projects Dialog** — Edits, creates, and deletes library projects as one batched save, opened from the New Tab screen's project controls.
- **Mockups Screen** — Provides a development-only interface for previewing UI mockups.
- **Test Screen** — Provides a development-only interactive gallery for shared UI components.

When adding a new major application component or screen, add it to this list with a one-sentence description.

## Response Guidelines

- I do not ask rhetorical questions. Answer my questions before proceeding.
- Do not answer my questions generically or abstractly. Do not speculate. Read over the code and be concrete and specific in your answers.
- Ignore any git stashed commits unless I specifically tell you to access them.
- When launching subagents, do not fork the parent conversation context. Always set `fork_turns` to `"none"` and provide the necessary context in the subagent's task instructions.
- Whenever you run a custom script to change files, like a python script or node script, make sure to explain what that script did in your next update to the commentary channel.

## Coding Guidelines

- Use Tailwind font size and line height classes exclusively unless specifically instructed otherwise.
- This is the only repository that uses any of this code, so you do not need to maintain backwards compability.
- Backwards compatibility is not required when refactoring.
- When adding Svelte lifecycle or reactivity (e.g., `onMount`, `onDestroy`, `tick`, reactive statements), include a short comment explaining its side effect/purpose; in Svelte 5 prefer runes/reactivity and avoid `beforeUpdate`/`afterUpdate`.
- Always use Svelte 5 Runes.
- Always use Svelte 5 Runes to store state instead of using Svelte's stores.
- Always use Svelte 5 snippets. Never use slots.
- Always follow Svelte 5 best practices. Avoid Svelte 4 styled code.
- Avoid deprecated `<slot>` rendering; prefer `{@render ...}` or explicit children functions to keep Svelte 5 warnings clean.
- When using render functions/snippets, declare `{#snippet ...}` inline inside the consumer’s component tags instead of passing snippet props where possible, to keep markup concise and consistent.
- When creating renderer components, only use colors from `src/renderer/src/styles/palette.css`, and ask permission before adding new colors to that palette.
- When adding colors to `src/renderer/src/styles/palette.css`, follow the rules at the top of that file.
- For control foregrounds, ghost and outline controls must brighten their text and glyphs on hover and focus, while filled and accented controls must keep their text and glyphs full white; semantic foregrounds such as warning and success must retain their semantic color.
- In `src/renderer/src/common/cthulhu-ui`, use classes for component identity, layout, and reusable visual variants. Compose root and icon classes with `mergeClasses` when accepting caller-provided classes.
- In `cthulhu-ui`, use scoped `data-*` attributes for transient visual state or enum-like styling hooks that CSS consumes, such as `data-variant`, `data-disabled`, `data-invalid`, or drag/drop state. Attribute selectors must be anchored to a component class, e.g. `.cthulhuUiComponent[data-state='true']`.
- In `cthulhu-ui`, use `aria-*` when the state has accessibility meaning, such as `aria-invalid`, `aria-pressed`, `aria-disabled`, or `aria-orientation`. Styling semantic accessibility state with scoped component selectors is acceptable.
- We are only developing support for Windows. Never develop support for other operating systems.
- Do not run prettier or a format command unless explicitly asked.
- When building playwright tests and validating positions, use either 1px or 2px tolerances, not more.
- Do not add tests for mockups.
- Never place icons on a filled background shape, such as an accent-colored square, circle, or badge behind the icon. Render icons directly on the surrounding surface and use the icon's own color for emphasis. This applies to components and mockups.
- `build/svelte/lucideStaticIcons.mjs` compiles every `@lucide/svelte` icon to static SVG markup, so it ignores Lucide's `setLucideProps` context defaults and the `nonScalingStroke` prop. Pass icon props directly instead.

## Project Structure & Module Organization

- `src/main/` — Electron main process (IPC handlers, library/prompt APIs).
- `src/preload/` — Safe bridge via `contextBridge` exposing `promptAPI`.
- `src/renderer/` — Svelte + TypeScript UI. App source in `src/renderer/src` (components, stores, actions, contexts, styles).
- `tests/vitest/` — Unit/integration tests (logic, filesystem with `memfs`).
- `tests/playwright/` — End‑to‑end UI tests; helpers/fixtures under `tests/helpers` and `tests/fixtures`.
- `tests/performance/` — Rendering performance scenarios with their own Playwright config, run only with explicit permission.
- Assets and packaging: `resources/`, `build/`, `electron-builder.yml`.

## Development Scripts

Run these WSL wrappers directly from the repository root. They switch to the repository root and invoke the corresponding Windows command. For Codex tool calls, use `sandbox_permissions="require_escalated"` and a 300000 ms timeout. Invoke the wrapper as the first command; do not run it through `bash`, `sh`, `timeout`, or a compound shell command.

- `./scripts/wsl-format.sh` — Run Prettier across the repository with `npm run format`.
- `./scripts/wsl-linttypecheck.sh` — Run ESLint and TypeScript checks with `npm run lint` followed by `npm run typecheck`.
- `./scripts/wsl-vitest.sh [arguments...]` — Run the Vitest suite with `npm run test:vitest`; any arguments are forwarded to Vitest.
- `./scripts/wsl-playwright.sh [arguments...]` — Run Playwright with `npm run test:playwright`; any arguments are forwarded to Playwright. See the Playwright section below for examples and additional rules.
- `./scripts/wsl-playwright-performance.sh [--no-profile] [--selector-stats] [--scenario name]...` — Run the rendering performance tests with `npm run test:playwright-performance`. Never run it without explicit permission from the user. See the performance section below.
- `./scripts/wsl-vscode.sh [path [line [column]]]` — Open the repository, a file, or a specific file position in Windows VS Code. For Codex tool calls, use `sandbox_permissions="require_escalated"`. Relative paths resolve from the repository root. Use `./scripts/wsl-vscode.sh --diff left-path right-path` to open two files in the VS Code diff editor.

### Running Playwright (Windows)

For Codex `functions.exec_command` Playwright runs, use `./scripts/wsl-playwright.sh`. The wrapper changes to the repository root in WSL, then calls Windows `cmd.exe` so Playwright still runs in the required Windows environment. Keep the 300000 ms timeout.

Never run multiple Playwright commands concurrently, including from subagents. Wait for the active run to finish before starting another because overlapping Electron workers can exhaust the Windows test environment and cause false startup or teardown timeouts.

Avoid overriding the reporter unless you include the custom reporter, because the default config already uses the dot reporter plus the console/page error reporter. If you hit a Svelte hydration/runtime error, search for the exact message online. Typical variants:
Console/page errors captured during Playwright runs are written to `temp/test-results/renderer-errors.txt` (plain text). If you override the reporter, include it explicitly (e.g., `--reporter=dot,./tests/helpers/RendererErrorReporter.ts`).

- WSL wrapper, all tests: `./scripts/wsl-playwright.sh`
- WSL wrapper, single file: `./scripts/wsl-playwright.sh tests/playwright/TestInfrastructure.spec.ts`
- WSL wrapper, multiple files: `./scripts/wsl-playwright.sh tests/playwright/PromptCollectionsMeasuredHeights.spec.ts tests/playwright/UserPersistence.spec.ts`
- WSL wrapper, single test with spaces: `./scripts/wsl-playwright.sh tests/playwright/PromptCollectionsPromptManagement.spec.ts --grep "preserves prompt order after navigating away"`

### Running Performance Tests (Windows)

Only run the performance tests when the user explicitly gives permission. They render on the real GPU in a visible window maximized on the primary monitor and take several minutes, which significantly affects the machine. Use a 600000 ms timeout, and never run them alongside another Playwright command.

- `tests/performance/PromptCollectionPerformance.spec.ts` holds every scenario and uses its own config, so the regular Playwright suite never runs it. Each run imports the fixture library into a real on-disk library database.
- Each scenario runs three measured runs with minimal frame tracking, then a profiling run that records a DevTools performance trace with labelled transitions. There are no pass/fail thresholds.
- `--no-profile` skips the profiling run when only checking baselines. `--scenario name` limits the run to that scenario and can be repeated. `--selector-stats` also records CSS selector statistics in the profiling run's trace, which slows that run, so compare its timings only with other selector-stats traces; the measured runs are unaffected.
- `home-collection-switching` measures first opens and returns between Home and four large collection tabs, returns that switch directly from one tab to the next, and opening a collection from a new tab.
- `prompt-collection-scrolling` measures ten seconds of mouse-wheel scrolling in each of three task collections with 1,000 25-line prompts apiece.
- On success the script prints `COMPLETE temp/performance/<Timestamp>`. That folder holds `summary.md` (medians of the measured runs), `results.json` (raw frame intervals and long animation frames), `<scenario>.trace.json` (open in the DevTools Performance panel or Perfetto), and `playwright-output.txt`. On failure the script prints the build or Playwright output followed by `FAILED temp/performance/<Timestamp>`, which keeps any completed runs.
- Record accepted baselines in the untracked `tests/performance/PerformanceBaselines.md`.

## Coding Style & Naming Conventions

- TypeScript, 2‑space indentation; formatting via Prettier; linting via ESLint (`eslint.config.mjs`).
- Svelte components in PascalCase (`MyComponent.svelte`); shared stores/actions/utilities in `camelCase.ts`.
- Respect path alias `@renderer` → `src/renderer/src`.
- Renderer must call main only through preload APIs; keep IPC channels typed and minimal.

### Persisted Writes

Use shared domain planners for persisted feature changes. Renderer edits use `runImmediateRendererDomainMutation` or `mutatePacedRendererDomainMutation` with `handleMainDomainMutation` in main. Main-originated edits use `runMainDomainMutation`. Storage adapters write inside the framework's SQLite transaction. Keep preference and content queries read-only. ESLint checks feature imports, direct mutation IPC, and low-level revision runners.

Saved project order, saved collection order, starter tabs and the first-launch library path commit through one main domain mutation on creation. Open repairs only stale or missing order rows and removes order belonging to deleted projects within that library. A clean open skips the order mutation.

The following operations have direct storage or lifecycle responsibilities. Keep each exception at its named entry point.

- **Create and first launch** — `Persistence/sqlite/LibraryDatabase.ts#publishLibrary` publishes the portable file with its identity, projects, membership and starter content. `publishInitializedLibrary` removes that file if private initialization fails.
- **Open** — `Library/LibraryLoader.ts` attaches and hydrates the database. Fresh tab initialization, tab repair, attached-note preference cleanup, last-opened time and remembered-path changes use domain mutations.
- **Rename and close** — `Library/renameLibrary.ts` validates, moves, reattaches and restores the Windows file on failure. The library name, path and startup preference commit through one domain mutation while rename holds the main queue. The `close-library` handler flushes via its renderer caller, clears caches and detaches the file.
- **Legacy import and upgrades** — `SqliteDataAccess.ts`, `LibraryStateMigration.ts`, `LibraryDirectory.ts` and `LibraryDatabase.ts#attachLibrary` create or upgrade databases and move older catalogs. `LibraryUiStateDataAccess.ts` and `MarkdownContentUiStateDataAccess.ts` clean legacy navigation and editor rows. `TabSessionPersistence.ts#loadOrMigrateTabSession` commits converted sessions and removes their source rows.
- **Window close** — `NormalStartup.ts#persistWindowState` saves native geometry and display mode synchronously on confirmed close and installer handoff.
- **Operational and test writes** — `PersistentLogWriter.ts` appends and rotates logs. `updates/UpdateSource.ts` downloads and installs Windows updates. Playwright profile setup, fixture publication and test SQL live in `main/index.ts`, `IntegrationTests/TestStartup.ts` and `SqliteDataAccess.ts`.

The remaining current preference write outside the framework is native window state at shutdown. A migration must finish that save before both confirmed close and installer handoff.

### Writing Playwright Tests

- Review similar tests in `tests/playwright`; copy the closest pattern.
- Initialize: `const { test, describe, expect } = createPlaywrightTestSuite()`.
- Select a library and start:
  - `const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'minimal' | 'sample' | 'empty' | 'virtual' | 'height', path?: '/libraries/...', autoSetup?: boolean } })`
  - `autoSetup` defaults to true; set `false` and call `await testHelpers.setupLibraryViaUI()` to exercise the dialog.
- Prefer `testHelpers` and `[data-testid=...]` selectors; avoid raw text when mapped.

```ts
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
const { test, describe, expect } = createPlaywrightTestSuite()

describe('My Feature', () => {
  test('works with a minimal library', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'minimal' }
    })
    await testHelpers.navigateToHomeScreen()
    await expect(mainWindow.locator('[data-testid="nav-button-home"]')).toBeVisible()
  })
})
```

## Commit & Pull Request Guidelines

- Commits: short, imperative present tense (e.g., “Fix tests”, “Add virtualization test”); group related changes; reference issues.
- Committing and pushing directly to `main` is allowed. When asked to commit or push, do it on the current branch, normally `main`. Never create a branch unless the user asks for one. If the working tree holds changes that aren't part of the task, stage only the task's files.
- Do not run `gh auth status` as a preflight for `git push` or other Git commands. Git uses the remote's configured authentication independently of GitHub CLI. Run `gh auth status` only when the user explicitly requests a GitHub CLI operation and its authentication state is material.
- Never run `git commit` and `git push` in parallel; finish the commit first, then push in a separate step.
- Git commands that write to `.git` must use escalated permissions in the tool call, even when they do not contact a remote. This includes `git commit`, `git merge`, `git rebase`, `git cherry-pick`, `git stash`, `git tag`, and any retry after a `.git/index.lock` or read-only filesystem error.
- For `git commit`, request escalation with a scoped persistent prefix rule for `["git", "commit"]` when available.
- PRs: include summary, rationale, testing steps, and screenshots/GIFs for UI changes.
- Checks must pass: `lint` + `typecheck` (run together), `test`. Keep PRs focused and reviewable.

## Security & Configuration Tips

- Do not access Node APIs in the renderer; use `src/preload` bridges.
- Avoid broad IPC; validate inputs in `src/main`.
- Never commit secrets; update config (e.g., auto‑update endpoints) via environment or local files.

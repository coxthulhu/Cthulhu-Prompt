---
name: persistence
description: Choose storage and domain mutation boundaries for Cthulhu Prompt content and preferences, including library lifecycle, schema versions, and native window state.
---

# Persistence

## Choose the right storage

- Keep globally shared library content in library files.
- Keep application settings and remembered UI state in SQLite as JSON objects.
- Choose the owner of each record separately from its user-specific or machine-specific storage scope.

## Window and tab ownership

All windows use one open library. Only the Playwright harness currently opens a second application window. Main resolves the window GUID from the registered Electron sender with `windowIdFor`. The main window uses the all-zero `MAIN_WINDOW_ID`.

| Owner | State |
| --- | --- |
| Application | System settings, `hasShownWelcome` and `lastLibraryPath` |
| Window | Native bounds and display mode in main-only `windowState`. Sidebar layout, fixed screens and attached-note sizing in `windowUiState` |
| Window within a library | Ordered tab IDs and selected tab or fixed screen in `libraryUiState` |
| Work tab within a library | Independent `libraryTab` record keyed by tab GUID, including navigation, search, scroll and Monaco view states |
| Library shared across windows | Content, project and collection order, attached-note visibility and one `closedCollection` location per collection |

`saveWindowTabs` debounces changes to individual tabs. It commits membership and selection changes together with affected tabs and reopening locations. Closing the last collection view in a window updates the shared location. When opening a collection, prefer the most recently accessed collection view in that window, then fall back to the saved location. Single-prompt tabs are excluded from both decisions.

## Classify state

- User-specific state represents preferences that should follow the user between machines: navigation choices, expansion, visibility, and whether Welcome has been shown.
- Machine-specific state depends on the local environment: filesystem paths, pixel sizes, positions, scroll offsets, window display modes, and editor view state.
- All system settings are user-specific, including font size.
- Give each state type one classification. Split records containing both kinds of state and reassemble them at the persistence boundary.

## Preserve ownership and data

- Keep independently owned state separate so one writer cannot overwrite another's changes.
- Save or delete related pieces atomically. Remove entity state when its owner disappears without affecting other entities or libraries.
- Content mutations never target the library tab session. The renderer prunes tab locations that reference deleted content and autosaves them, and opening a library repairs any saved session that still does, so a tab-session conflict cannot roll back content.
- Keep application-facing data contracts independent of storage layout.
- Preserve existing values during migration. Commit imported data before removing its source, and make retries safe.
- Retain invalid import sources and log the failure. Use defaults when no usable persisted state exists.
- Verify persistence through restoration, migration failure and retry, and isolation between owners and storage scopes.

## Persisted writes

Use domain mutations for application content and preferences. Renderer edits use the [shared domain mutation workflow](../tanstack-db/mutations/SKILL.md). Main-originated edits use `runMainDomainMutation`. When a file operation already holds the queue through `withMainDomainMutation`, use its supplied `commit`, which commits each dataset once. Plan every change to the live stores as one commit. Records that must stay out of the live stores, such as a library that is not open, commit to a scratch dataset from `createScratchDataset`. Keep storage queries read-only and apply writes through the entity adapters inside the framework's SQLite transaction.

- **Create and first launch.** Seed the portable library identity, projects, membership and starter content through a scratch dataset that writes the temporary attached database. Publish the file after that commit. Save private project and collection order and starter tabs through a second scratch dataset. Remove the published file if private initialization fails. First launch then remembers the new library's path in its own mutation.
- **Open.** Hydrate the attached file. Repair only stale or missing order and remove orphan order rows for that library. Initialize or repair tabs, prune attached-note preferences, and record the open time and remembered path through mutations.
- **Rename and close.** Hold the main queue across the Windows file move and the mutation for the library name, path and startup preference. Restore the previous file on failure. On library close, flush pending edits before clearing caches and detaching.
- **Window shutdown.** After renderer autosaves settle, await the native geometry and display-mode mutation before permitting confirmed close or handing off to the installer.

## Schema upgrades

Schema initialization writes directly to SQLite. The profile and library databases each use schema version 2 and upgrade version 1 independently.

- **Profile.** `SqliteDataAccess.ts` runs `migrateWindowSessions` and updates the version in one transaction. It assigns existing layout, geometry and per-library tab membership to the main window, splits out tabs and closed locations for every library, and preserves selection when replacing legacy tab IDs with GUIDs.
- **Library.** `LibraryDatabase.ts` upgrades stored rulesets to workflows when attaching a version 1 file.

Both reject other stored versions. Add an upgrade step and raise the affected version for future schema changes.

File publication, removal and Windows rename belong to `LibraryDatabase.ts` and `Library/renameLibrary.ts`. Diagnostic logs, updater downloads and installer handoff, and Playwright profile setup, fixture publication and test SQL have dedicated operational entry points.

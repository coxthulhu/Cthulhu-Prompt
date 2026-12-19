# Changelog

## 0.0.48

### New Features

- **Drag Tabs Between Windows** - You can now move a tab to another window or give it a window of its own.
  - Drag the tab onto another window's title bar and drop it where the blue line appears.
  - Drop the tab on the desktop to open it in a separate window, even on another monitor.
  - The tab keeps its scroll position, text selection, and navigation history.

### Feature Updates

- Each tab keeps its Back and Forward history when you reopen a library.
- When you reopen a library, the active tab restores your cursor or text selection in the field you were editing.

### Bug Fixes & Technical Changes

- The app uses Koffi to detect which window is under the pointer during a tab drag.

## 0.0.47

### New Features

- **Back and Forward Navigation** - You can now retrace your steps within a tab, as in a web browser.
  - Click the Back and Forward arrows in the toolbar, press Alt + Left and Alt + Right, or use your mouse's side buttons.
  - Each tab keeps its own history of up to 100 collections, categories, prompts, and New Tab visits.
  - Going back restores the field and cursor you left, even after the prompt has moved.

### Feature Updates

- One toolbar now spans the sidebar and screen, showing the full path from All Projects to the open prompt.
- All Projects in the toolbar replaces the sidebar's Show All button.
- Each tab now keeps its own place in every collection it visits, so a collection opened in a new tab starts at the top.
- Moving a prompt with keyboard shortcuts now scrolls only as far as needed to keep it in view.
- Full-screen editors keep five lines visible around the cursor.

### Bug Fixes & Technical Changes

- Completed and archived prompts now stay open full screen instead of returning to the collection.
- Split buttons keep their highlighted border while their More Options menu is open.
- Development scripts run the same way from Windows and WSL.
- Overlapping Playwright tests are consolidated to reduce Electron launches.

## 0.0.46

### New Features

- **Multiple Windows** - You can now open extra windows on your library to work in several collections side by side.
  - Click the New Window button in the main window, which alone keeps Home, Settings, and App Updates.
  - Each window has its own tabs, and edits show up in every window right away.
  - Extra windows reopen with the library unless you close them individually.

### Feature Updates

- Rulesets are now called workflows.
- Windows reopen on the monitor they were last on, even when maximized or spanning monitors.
- Editors on the single prompt screen can scroll past the last line, as in VS Code.
- Changes now save half a second after your last edit instead of two seconds.

### Bug Fixes & Technical Changes

- Untitled entries that still hold only their category's initial prompt text now delete without confirmation, like blank entries.
- Windows no longer grow slightly each time they reopen at fractional display scaling.
- Deleting content no longer saves tab locations in the same transaction, so a tab conflict can't roll back the deletion.

## 0.0.45

### Bug Fixes & Technical Changes

- Database updates.

## 0.0.44

### New Features

- **Category Initial Prompt Text** - You can now give each category starting text for new prompts.
  - Fill in Initial Prompt Text for a category in Manage Categories.
  - New tasks, routines, and rulesets in that category start with it.
- **Add Notes from Dividers** - You can now add a standalone note anywhere between your prompts.
  - Right-click a divider or click the chevron beside its add button, then choose Add Note.

### Feature Updates

- Templates are now called rulesets.
- Workspaces are now called libraries and are stored in a Libraries folder.
- Category full descriptions are replaced by Initial Prompt Text.
- Manage Categories appears first in the collection actions menu.

### Bug Fixes & Technical Changes

- Settings from the old SystemSettings.json file are no longer imported.
- Library and app state save through main-process domain mutations.

## 0.0.43

### Feature Updates

- Copy with Template and Copy without Template buttons replace the lightning bolt on tasks and routines.
- The Set Template dialog adds a Set Template and Copy button.
- The settings sidebar adds Go to Top and Collapse All Sections buttons.
- The collection sidebar's Collapse All Categories button moves next to Go to Top.
- Loading spinners appear after half a second.
- Loading overlays close without fading out.
- Project abbreviations are removed.

### Bug Fixes & Technical Changes

- Collapsed settings sections stay collapsed after restarting the app.
- Playwright tests build into a separate out-test folder.

## 0.0.42

### New Features

- **Standalone Notes** - You can now turn an attached note into its own note to organize your thoughts alongside your prompts.
  - Click the Separate Note button in an attached note's header.
  - Standalone notes appear as italic entries in the prompt tree.
  - They can be opened, moved, completed, archived, and deleted like prompts.

### Feature Updates

- An attached note's header chevron expands and collapses it, replacing the show/hide button.
- Deleting a collection or project requires typing confirm.
- Dialogs focus their first field or button when they open.
- Enter confirms a dialog whose only field is a text field.
- Prompts opened from the prompt tree appear 35% down the collection.
- Collections scroll and load faster.
- New Tab collection tiles show a chevron on hover in place of the Open tag.

### Bug Fixes & Technical Changes

- The Windows Installer download in release notes is labeled Recommended.

## 0.0.41

### New Features

- Added prompt, collection, and project counts, file size, and last opened time to each workspace in the Open Workspace dialog, which lists the open workspace first and the rest by most recently opened.

### Changes

- Sign the app, installer, and portable executable with Azure Artifact Signing, and check that downloaded updates are signed by the same publisher.
- Use Prompts as the collective term for tasks, routines, and templates, such as in the Home counts and the New Prompt Focus setting.
- Name the Create Collection dialog's type cards Task Prompts, Routine Prompts, and Template Prompts.
- Moved Rename on Home to a pencil button after the workspace title.
- Open My Routines before My Templates in new workspaces.
- List the Define Example Tasks in Files example before the Add Birthday Date to Settings Page example in new workspaces with examples.
- Capitalize the counts on New Tab collection tiles, such as 3 Tasks, and show the collection name on hover.
- Use one keyboard focus outline for every control.
- Shortened the editor line count setting descriptions.
- Scroll collections faster.

### Fixed

- Fixed a new prompt taking focus after another control was focused while it loaded.

## 0.0.40

### Changes

- Renamed prompts to tasks throughout the app. Existing My Prompts collections are renamed to My Tasks, and untitled New Prompt items to New Task.
- Open a collection created from the New Tab screen in that tab.
- Keep Find from jumping to a match while typing the query. Enter and F3 go to the next match from the last result or the editor selection.
- Removed the Import button on Home and the automatic import of workspaces saved as Markdown folders before 0.0.38.
- Switch tabs and scroll collections faster.
- Hide the collection loading overlay without a fade.

### Fixed

- Fixed editors leaving blank space after folding a section and cutting off text after unfolding one.

## 0.0.39

### Changes

- List Template Collection last in the Create Collection dialog, after Prompt and Routine collections.
- Updated Lucide icons to the Svelte 5 package.
- Create the GitHub release draft before uploading installers, and verify that both installers and the auto-update files were uploaded before publishing.

## 0.0.38

### New Features

- Added routine collections for prompts you reuse, which stay active after copying and can be archived when you stop using them. Existing workspaces gain an empty My Routines collection in each project, and new workspaces with examples include an Update the Changelog routine.
- Added a Default Workspace that is created on first launch and opens with the Welcome dialog.
- Added renaming the open workspace from Home.
- Added a sidebar toggle to the title bar.
- Added a Home card that suggests opening a new tab when the workspace has no open tabs.
- Added counts of collections and projects hidden by search on the New Tab screen.
- Added the project to the collection header and the single-prompt path.
- Added a simple example template to new workspaces with examples.

### Changes

- Store each workspace in its own SQLite database in `%APPDATA%\CthulhuPrompt\Workspaces` instead of a folder of Markdown files. The last opened workspace is imported automatically.
- Open on Home now lists saved workspaces, and Open Workspace Folder selects the workspace database in Explorer.
- Choose the collection type in the Create Collection dialog, which describes each type.
- Require collection names to be unique across all collection types within a project.
- Open the starter collections in tabs when creating a workspace, and explain collection tabs in the Welcome dialog.
- Confirm before closing Manage Projects or Manage Categories with unsaved changes.
- Scroll a prompt's body or attached note with the mouse wheel while any of its title, body, or note has focus.
- Moved New Tab project settings to a gear button beside New Collection, show projects with a plain folder icon, and show drop indicators when reordering projects and collections.
- Size dropdown menus to fit their text.
- Set the default window size to 1440x900.
- Keep selected items unchanged on hover and use the arrow cursor for selectable options.
- Inset sidebar content while keeping separators full width.
- Switch faster between collection, single-prompt, and New Tab screens.

### Fixed

- Fixed category context menus staying open when their row is left-clicked.
- Fixed resizing the sidebar changing the collection's scroll position.
- Fixed prompt editor syntax highlighting errors when inserting lines quickly.

## 0.0.37

### New Features

- Added work tabs to the title bar for opening collections and single prompts side by side, with drag reordering, middle-click closing, and scrolling when tabs overflow.
- Added restoring open work tabs, each tab's collection, prompt, and screen locations, and sidebar expansion after restarting.
- Added a New Tab screen that lists the workspace's projects and collections, with search and drag reordering, and opens a clicked collection in that tab.
- Added projects for grouping collections, managed with the Manage Projects dialog, moving existing collections into a Default Project automatically.
- Added a full-screen single-prompt editor with a resizable attached note.
- Added a settings sidebar that jumps to each System Settings section and setting.
- Added an Update Channel setting for also receiving prereleases.
- Added the .cthulhuprompt file association to open workspaces by double-clicking, renaming existing .cthulhuprompt.json workspace files automatically.
- Added double-clicking a template, or No template, in the template selector to choose it and copy the prompt.

### Changes

- Moved Home, System Settings, and App Updates into the title bar, replacing the activity bar, Workspace Popup, collection quick pickers, and collection favorites.
- Moved Rename Collection and Manage Categories into the sidebar actions menu.
- Replaced the Tab and Shift+Tab focus shortcuts with arrow keys that move between a prompt's title, body, and note at their edges.
- Renamed the attached note max lines setting to reserved lines and let notes grow into lines the prompt leaves unused.
- Delete blank attached notes without confirmation, including when they are hidden.
- Close the App Updates popup by clicking outside it.
- Keep System Settings controls enabled while changes save.
- Refined sidebar tree icon and count label colors.

### Fixed

- Fixed startup failures leaving the app hanging; they now show an error and exit.
- Fixed mouse wheel scrolling in a prompt editor scrolling the surrounding screen after reaching the editor's edge.

## 0.0.36

### New Features

- Added attached notes for prompts and templates, with per-user visibility and a setting for the maximum visible note lines.
- Added collection quick pickers to the sidebar for switching between collections.
- Added collection favorites that pin starred collections to the top of the collection selector.
- Added Ctrl+Shift+Up and Ctrl+Shift+Down shortcuts to move prompts, replacing the editor move arrows.
- Added a Workspace Popup on the activity bar mascot that shows the workspace name and path and opens its folder.

### Changes

- Renamed prompt folders to collections, migrating existing workspaces automatically.
- Stored collection order and workspace state per user to better support multiple users sharing a workspace.
- Prompt and template files now use stable numeric filenames, migrating existing workspaces automatically.
- Renamed Settings to System Settings and moved it in the activity bar.
- Renamed the sidebar overview button to Go to Top and the starter collection to My Prompts.
- Refined button, dropdown, selector, and workspace popup styling.

### Fixed

- Fixed the App Updates button not closing the popup when clicked again.
- Fixed gaps and doubled borders in split buttons and segmented controls at fractional DPI scaling.
- Fixed collection dropdown rows animating when the list changed outside of drag reordering.
- Fixed punctuation in the sidebar empty category message.

## 0.0.35

### Changes

- Allow copying Backlog prompts and confirm moving Backlog, Completed, or Archived prompts to In Progress when copied.
- Toggle the sidebar by clicking the current activity button; switching activities opens the sidebar.
- Place prompts moved into Active at the top of their category.
- Refined confirmation dialog styling and spacing.

### Fixed

- Fixed F3 starting an empty search from the selected text or word at the cursor.
- Fixed background scrolling while editor context menus are open.
- Fixed folder renaming when only capitalization or display-name spacing changes.
- Removed redundant Tab stops from prompt and template dividers.

## 0.0.34

### New Features

- Added App Updates with optional automatic checks and background downloads, restart-to-install for installed Windows copies, and release links for portable copies.
- Added a setting to focus the title or editor when creating prompts and templates.
- Added F3 and Shift+F3 navigation through find results.

### Changes

- Updated the prompt editor and refined find highlighting, inactive selections, and whitespace display.
- Simplified category styling and changed Backlog icons to clocks.
- Allow external links to open in their associated applications.
- Added direct Windows installer and portable download links to release notes.

### Fixed

- Fixed find selection, cursor navigation, and Unicode matching.
- Preserved find results when reordering or deleting prompts and improved scrolling to offscreen matches.
- Fixed keyboard shortcuts and Escape handling across editors, dialogs, and menus.
- Fixed pasted text gaining unwanted snippet markers.
- Fixed dropdown positioning during layout changes and editor popups appearing behind screen controls.
- Fixed initial sidebar section sizing alongside previously saved sections.

## 0.0.33

### New Features

- Added a first-launch welcome guide, also accessible from Home.
- Added archiving and restoring prompt templates.
- Added prompt drag-and-drop onto sidebar status section headers.
- Added one-click creation from empty Active, Backlog, and template sidebar sections.
- Added saved status views and sidebar section visibility for each prompt folder.
- Added persistent scroll positions for each folder's status views.
- Added find-match highlighting in prompt titles.

### Changes

- Improved current find-match contrast.
- Redesigned Home with a compact workspace summary and grouped actions.
- Refined Settings, prompt folder headers, and workspace and folder dialogs.
- Open the My Prompts Active view after creating a workspace.
- Keep sidebar selection synchronized when editing prompts or using their controls.
- Require acknowledgement before deleting a prompt or template folder.
- Expanded bundled example prompts and templates.
- Updated Electron and SQLite and tightened resource access and Markdown metadata handling.

### Fixed

- Fixed find navigation after moving the cursor or reopening search.
- Fixed empty-folder creation controls and flicker when adding prompts.
- Improved drag, resize, and scrollbar reliability when the pointer leaves the window.
- Fixed workspace creation being interrupted during validation.
- Restored the workspace picker’s last-used directory across restarts.
- Fixed sidebar highlighting when viewing a folder overview.
- Fixed SQLite installation on Windows.

## 0.0.32

### New Features

- Added separate Task Prompts and Prompt Templates activities with independent folder ordering and navigation state.
- Added a centralized category management dialog for creating, editing, and deleting categories.
- Added automatic workspace schema migrations for existing workspace data.

### Changes

- Added short category descriptions and refreshed the default prompt categories.
- Standardized typography, headings, empty states, controls, and dialog, sidebar, and editor layouts.
- Moved prompt navigation highlighting to the editor sidebar rail.

### Fixed

- Fixed stale workspace and editor state when switching workspaces.
- Fixed prompt drops in the folder selector.
- Fixed navigation after deleting a prompt or template folder by selecting the next available folder.
- Fixed prompt folder find scrolling in small sidebars.
- Fixed incorrect prompt folder icons and preserved sidebar status label casing.
- Fixed long Home screen descriptions being clipped instead of wrapping.

## 0.0.31

### New Features

- Added categories for organizing prompts and templates, with descriptions, drag-and-drop ordering, and category management.
- Added Backlog and Archived prompt statuses, with drag-and-drop movement between status groups.
- Added collapsible, resizable sidebar status sections and a sidebar collapse toggle.

### Changes

- Replaced nested prompt folders with categories and reorganized prompt storage into status folders.
- Simplified template selection to one template per prompt and added a bundled example template.
- Added prompt folder deletion from the sidebar and included expanded category descriptions in search.
- Refined prompt editor controls, navigation, dropdowns, and sidebar styling.

### Fixed

- Fixed pending edits being lost when closing a workspace and conflicts when deleting prompts.
- Fixed find cursor selection and editor focus restoration.
- Fixed prompt ordering during status changes and restored category selections on startup.
- Fixed scrolling jumps and feedback loops, drag-and-drop targeting, and sidebar section sizing.

## 0.0.30

### New Features

- Added support for applying multiple ordered templates to a prompt.
- Added quick template selection when copying prompts and prompt status indicators in the sidebar tree.
- Added bundled example prompts and a default template folder to new workspaces.

### Changes

- Redesigned template selection with folder browsing and staged multi-selection.
- Moved nested folder actions into context menus and refined prompt status controls.
- Refined home screen responsiveness, prompt tree navigation, editor actions, and shared interface styling.

### Fixed

- Fixed prompt navigation and scrolling when selecting completed prompts or moving and reordering prompts.
- Fixed fallback prompt numbering, find results after title edits, and prompt tree drag-and-drop edge cases.
- Fixed virtual scrollbar interaction, high-DPI prompt tree rendering, home screen overflow, and Windows application identity.

## 0.0.29

### Changes

- Made collapsed prompt and template folder summaries clickable to expand their contents.

### Fixed

- Fixed numbered fallback prompt names so collisions increment the existing suffix.

## 0.0.28

### New Features

- Added prompt template folders for creating, organizing, editing, moving, and deleting reusable templates.
- Added per-prompt template selection and a Prompt Text parameter that applies templates when prompts are copied.

### Changes

- Expanded workspace navigation and folder ordering to include both prompt and template folders.
- Reworked subfolder settings controls and refined editor labels, icons, actions, and spacing.

### Fixed

- Fixed prompt card actions and content clipping in narrow layouts.
- Prevented development-mode restarts from taking focus.

## 0.0.27

### New Features

- Added interactive nested prompt folders throughout the editor and sidebar, including recursive navigation and divider-based creation.
- Added drag-and-drop moving and reordering for prompts and subfolders across nested folder hierarchies.
- Added deletion for root prompt folders and subfolders.
- Added temporary edit indicators to prompt cards.

### Changes

- Expanded nested folder controls with renaming, prompt actions, statuses, and per-folder behavior.
- Made folder descriptions, prefixes, and suffixes optional, with add/remove controls and collapsed summaries.
- Updated completed prompt aggregation and folder selector metadata to include descendant folders.
- Refreshed folder hierarchy, prompt editor, status controls, dividers, buttons, and Monaco theme styling.

### Fixed

- Fixed nested drag-and-drop targeting, indicators, ghost styling, and ordering around subfolders.
- Fixed virtualized editor commands and focus behavior, including remounts and application reloads.
- Fixed Monaco rendering at fractional display scaling and tokenization races when editors are recycled.
- Fixed folder header, sidebar title, and prompt metadata sizing issues.

## 0.0.26

### New Features

- Added prompt folder subfolder support for creating, moving, loading, and persisting nested folders.
- Added prompt folder renaming from the folder editor.
- Added prompt statuses for Todo, In Progress, and Completed, with editor title status controls.

### Changes

- Updated completed prompt storage to use prompt status frontmatter and show completed prompt counts in folder headers.
- Mark prompts as In Progress after copying and show status pills in the editor.
- Refined home workspace actions, prompt divider controls, more-options menus, button states, and virtual row spacing.
- Reduced the default prompt editor minimum height to two lines.

### Fixed

- Fixed prompt movement so downward reorders no longer briefly shift or unmount the moved row.
- Fixed divider-created prompts so they receive focus without forcing extra auto-scroll.
- Fixed prompt filename collision handling so duplicate sanitized titles get stable ID suffixes.
- Fixed virtualized editor scrolling and row positioning around Monaco clicks and device-pixel rounding.
- Fixed prompt folder title edit clicks so they do not toggle the folder section.

## 0.0.25

### New Features

- Added initial prompt subfolder filesystem support for loading nested prompt folders.
- Added a persistent show/hide toggle for prompt folder settings.

### Changes

- Reworked prompt folder settings into the folder editor card with clearer field descriptions.
- Updated prompt folder ordering storage to support mixed prompt and folder entries.
- Refined prompt folder gutters, sidebar alignment, prompt divider height, and dialog surfaces.

### Fixed

- Fixed prompt editor sidebar controls stealing focus from the active editor.
- Fixed prompt folder find navigation for matches inside collapsed folder settings.

## 0.0.24

### New Features

- Added completed prompts, including complete/uncomplete actions and a completed prompts view.
- Added sidebar prompt creation for the selected prompt folder.
- Added prompt folder modified times in the folder selector.

### Changes

- Moved folder settings into the selected folder sidebar actions menu.
- Simplified the sidebar prompt tree to focus on the selected folder's prompts.
- Collapsed folder settings by default and refined empty-folder, hover, and prompt editor control states.

### Fixed

- Fixed prompt folder breadcrumb navigation.
- Fixed folder selector drag reordering previews and drop stability.
- Fixed prompt navigation after moving prompts.

## 0.0.23

### New Features

- Added a prompt folder find button to the prompt folder header.
- Added drag-and-drop reordering inside the sidebar prompt folder selector.
- Added support for dragging prompts onto folders in the selector to move prompts across folders.
- Added persistence for the last opened prompt folder when returning from the activity bar.

### Changes

- Moved prompt folder reordering from prompt tree rows into the prompt folder selector dropdown.
- Refined prompt editor cards, title areas, Add Prompt dividers, and sidebar prompt tree row states.
- Consolidated shared renderer UI components and palette tokens around the non-flat component naming.

### Fixed

- Fixed blank workspace creation so disabling examples still creates an empty My Prompts folder.
- Fixed empty prompt folder workspace handling in the sidebar and prompt folder navigation.
- Fixed dropdown drag layering, drop indicator alignment, label clipping, and show-all drop targeting.

## 0.0.22

### New Features

- Added a sidebar activity bar for primary app navigation.
- Added a sidebar prompt folder selector with quick folder switching and add-folder access.
- Added shared flat UI components, including flat dialogs, dropdowns, buttons, cards, rows, inputs, and separators.

### Changes

- Refreshed Home, Settings, workspace creation, prompt folder dialogs, and sidebar surfaces with the new flat UI styling.
- Reworked prompt folder settings into separate virtualized rows with section gutters.
- Moved prompt tree folder actions into a folder options dropdown and refined prompt tree row behavior.
- Updated prompt editor, prompt folder, and sidebar spacing, typography, icons, and palette usage.

### Fixed

- Fixed dropdown popup positioning, sizing, dismissal, and background scroll behavior.
- Fixed prompt folder hydration and navigation coverage around virtualized folder settings.

## 0.0.21

### New Features

- Added persisted prompt folder ordering with sidebar drag reordering.
- Added folder-level prompt prefix and suffix settings.
- Added prompt tree controls for expanding or collapsing all folders.

### Changes

- Updated prompt fallback title behavior for untitled prompts.
- Renamed workspace metadata files and updated folder order storage.
- Refined prompt folder settings, home screen, sidebar, and shared control styling.

### Fixed

- Fixed workspace open failures so they show an error dialog.

## 0.0.20

### New Features

- Added a prompt editor maximum line count setting.
- Added prompt divider drop targets for dragging prompts directly to Add Prompt rows.
- Added shortcuts for opening the current workspace folder and reporting issues on GitHub.

### Changes

- Refreshed Home, Settings, sidebar, prompt tree, and shared control styling.
- Reworked prompt drag/drop feedback with drag ghosts, dimmed dragged rows, and clearer drop indicators.
- Replaced separate expand/collapse folder actions with one context-aware sidebar toggle.
- Improved workspace screen persistence and settings numeric controls.

### Fixed

- Fixed prompt drag/drop edge cases around no-op drops, post-drag clicks, and row selection after dragging.
- Fixed prompt move controls so they stay anchored while reordering large prompts.
- Fixed stale or malformed persisted workspace screen selections falling back to Home.

## 0.0.19

### New Features

- Added prompt editor metadata for prompt counts and modified times.
- Added expanded Monaco editor language support.

### Changes

- Reorganized the workspace disk layout.
- Refreshed home screen, sidebar, prompt tree, and prompt editor spacing and styling.
- Updated app data path and naming behavior.

### Fixed

- Fixed Monaco editor dark theme, click handling, and resize relayout behavior.
- Fixed prompt tree drop target behavior.

## 0.0.18

### New Features

- Added sidebar actions to expand or collapse all prompt folders.
- Added HTML grammar support to the Markdown editor.

### Changes

- Moved folder settings into prompt tree rows and polished sidebar folder actions.
- Refreshed prompt editor and prompt folder surfaces, including add-prompt rows, shared card styling, section headers, and spacing.
- Consolidated shared Cthulhu UI components and removed unused shadcn UI components.
- Upgraded Electron, Monaco, Lucide, Svelte, and development tooling dependencies.

### Fixed

- Fixed prompt title tab focus behavior.
- Fixed prompt folder creation validation flicker.
- Fixed dialog overlay positioning and invalid-workspace error dialogs.
- Fixed prompt divider sizing in virtualized prompt lists.
- Fixed prompt header subtitle spacing.
- Fixed editor frame clicks so they focus the Monaco editor.

## 0.0.17

### New Features

- Added prompt editor rail controls for moving prompts up or down without dragging.

### Changes

- Refreshed prompt editor rows with a card-based layout, icon-only copy/delete actions, updated drag handles, and prompt metadata styling.
- Tightened home screen spacing, title separation, and workspace card layout.
- Standardized shared UI component variants, corner radii, icon tiles, button states, shadows, and input styling.

### Fixed

- Fixed prompt move controls so boundary actions are disabled when a prompt cannot move farther.

## 0.0.16

### New Features

- Added a dedicated Create Workspace dialog with workspace naming, folder selection, final path preview, optional examples, and folder status validation.
- Added clearer workspace error dialogs with expandable details.

### Changes

- Split opening an existing workspace and creating a new workspace into separate home screen flows.
- Refreshed workspace and prompt folder dialogs with shared inputs, floating validation messages, status badges, and updated button styling.
- Refined renderer palette, sidebar text colors, hover states, and shared card/button styling.

### Fixed

- Fixed missing-workspace handling so opening a non-workspace folder now shows an explicit Workspace Not Found message.
- Fixed dialog disabled and cancel states during in-progress creation actions.

## 0.0.15

### New Features

- Added workspace summary details to the home screen, including workspace status, prompt count, and prompt folder count.
- Added an About section to Settings for app version details.

### Changes

- Refreshed the home screen with new workspace information cards, action buttons, and responsive title sizing.
- Updated Settings and shared UI surfaces for more consistent card, icon, button, and text styling.
- Converted renderer palette tokens to semantic OKLCH colors and documented palette rules.
- Increased the default app window size and tightened sidebar transition timing.

### Fixed

- Fixed home screen responsive layout issues.
- Fixed colored button hover states.

## 0.0.14

### Changes

- Refreshed shared UI styling across the home screen, settings screen, and sidebar prompt tree for more consistent visuals and interaction states.
- Consolidated shared renderer UI building blocks and palette usage to keep buttons, toggles, and numeric inputs visually consistent.

### Fixed

- Fixed prompt tree scrolling and layout near the end of the list so bottom spacing and scrollbar behavior are more stable.

## 0.0.13

### New Features

- Added edge-aware prompt tree drag-and-drop, including dragging prompts directly from the sidebar tree and dropping them before or after other prompts across folders.
- Added a setting to show or hide line numbers in prompt editors.

### Changes

- Restyled the system settings screen and refreshed prompt folder header/title bar visuals.
- Refined sidebar drag/drop highlighting, cursors, and prompt folder header interactions.

### Fixed

- Fixed prompt drag/drop stability in virtualized lists so drags stay active while scrolling and reordering behaves more reliably.

## 0.0.12

### New Features

- Added sidebar drag-and-drop for moving prompts within a folder and between folders.
- Moved prompt metadata into Markdown frontmatter and split folder descriptions into their own Markdown files.

### Changes

- Simplified prompt file metadata by standardizing on `createdAt` and removing modified-date tracking.
- Refined prompt-tree drag/drop indicators, overlay behavior, and cursor feedback.

### Fixed

- Fixed prompt-tree fallback titles for unopened untitled prompts.
- Fixed prompt drag/drop hit testing and scroll anchoring in long prompt lists.

## 0.0.11

### New Features

- Changed the way data is stored on disk to be more source-control and AI-agent friendly.
- Added a new in-memory atomic persistence/data transaction framework with revision tracking. Should improve performance significantly.

### Changes

- Migrated existing IPC flows to the new data framework.
- Refactored persistence helpers, staged change plumbing, and prompt mutation/snapshot internals.
- Updated folder settings behavior to stay highlighted at top scroll.

### Fixed

- Fixed prompt tree title live updates.

## 0.0.10

### New Features

- Added prompt rows within the sidebar tree and jump/scroll synchronization between folders and the tree.
- Added persistence for expanded and collapsed folder state in the prompt tree.

### Changes

- Shifted prompt-folder navigation/state restore from the outliner to the sidebar prompt tree.
- Refined sidebar tree layout and interactions (spacing, insets, hover actions, icon alignment, and labels).
- Simplified prompt navigation and sidebar sizing state, and standardized Playwright selectors to test IDs.
- Added summary/full prompt loading plumbing for prompt folder views.

### Fixed

- Fixed prompt find behavior around Ctrl+F selection seeding, loop anchoring, and reselection jumps.
- Fixed Monaco autoscroll during view state restore.
- Fixed workspace prompt draft hydration and prompt-tree interaction edge cases.

## 0.0.9

### New Features

- Added SQLite-backed local persistence for app/user state and prompt UI state.
- Added a virtualized, collapsible sidebar prompt tree with folder/prompt counts.
- Added persistence for window bounds/startup state and Monaco view state restoration.

### Changes

- Refreshed sidebar and prompt-tree styling.
- Migrated the compact Playwright runner from PowerShell to Python and streamlined success output.

### Fixed

- Fixed Playwright startup/readiness synchronization and related persistence test stability.
- Fixed prompt-tree row rendering/width issues and sidebar width hydration test regressions.
- Fixed dev/test screen scrolling behavior.

## 0.0.8

### New Features

- Added persistence for prompt-folder navigation context, including scroll position and outliner restore when returning to a folder.
- Improved Monaco syntax highlighting with upstream VSCode compatibility and theme support.

### Changes

- Refactored prompt-folder screen internals (controller/virtual content/settings row) and modularized renderer session UI caches.
- Reworked workspace persistence/autosave flow and simplified persistence data model/versioning.
- Updated sidebar loading-state handling and anchored the prompt find widget inside the folder screen layout.

### Fixed

- Fixed prompt-folder restore edge cases for tiny scroll offsets, outliner selection sync, and center-row targeting.
- Fixed workspace persistence serialization issues and improved autosave reliability test coverage.
- Fixed Monaco integration/runtime issues (optimizeDeps setup, TextMate worker/CSP wiring, and VSCode API runtime setup).
- Improved Playwright stability by removing sleep-based waits and fixing startup/edit-context helper readiness.

## 0.0.7

### New Features

- Added startup persistence for user/workspace UI state (restoring last workspace, selected screen, and sidebar widths).
- Added a prompt-folder loading overlay during hydration/loading.

### Changes

- Updated prompt folder description to have parity with all other prompt folder text editors (find integration, resizing, hydration).
- Moved persistence hydration/sync to startup IPC + renderer flows and consolidated loading-overlay state handling.
- Improved editor/runtime performance with Monaco startup warmup, mount/relayout tuning, reload draft-cache reuse, and virtual scroll tuning.
- Simplified IPC and draft-mutation internals; updated Svelte/dev script/tooling configuration.

### Fixed

- Fixed regressions from recent Svelte upgrades.
- Prevented prompt-folder draft updates from applying before hydration.
- Stabilized Monaco relayout/mount behavior during settings changes.

## 0.0.6

### Changes

- Refactored the TanStack data and IPC layers into a unified typed revision/update flow and removed legacy duplicate paths.
- Migrated prompt, prompt-folder, and system-settings drafts to paced autosave transactions with local-only draft collections and improved optimistic mutation handling.

### Fixed

- Enforced a strict draft-sync contract so server updates only apply to already-loaded drafts.
- Patched local-only mutation acceptance for system settings to improve blur/save persistence consistency.
- Added regression coverage for prompt editor font-size persistence.

## 0.0.5

### New Features

- Added a reusable Svelte dropdown menu system and integrated folder actions in prompt folders.
- Added a prompt editor minimum-lines setting.

### Changes

- Migrated to TanStack DB based mutation and query flows (create, update, delete) across the app.
- Refined sidebar and outliner behavior/polish (sizing, hover/focus interactions, and labels/copy).

### Fixed

- Fixed virtualized window measurement padding reactivity and resize hydration timing issues.
- Fixed outliner selection syncing when switching folders.

## 0.0.4

### New Features

- Added a prompt outliner panel for navigating prompts.
- Added prompt folder settings with a folder description editor.
- Added a custom Windows window title bar.
- Added optional example prompts during workspace creation.

### Changes

- Updated workspace storage to use the `Prompts/` folder plus workspace/folder IDs and renamed prompt files.
- Refreshed home screen and settings layouts; settings now autosave and prompt font size applies across the editor.
- Refined virtual list styling to better match Monaco.

### Fixed

- Improved virtualized list scrolling stability (anchoring, DPI snapping, centering) and auto-scroll edge cases.
- Fixed outliner selection behavior on click.
- Prevented root drive workspace selection and duplicate prompt folder names.
- Flushed autosaves on close to avoid losing recent edits.

## 0.0.3

### New Features

- Prompt folder find widget with match navigation and highlighting in prompt titles/bodies (including Monaco editor highlights).

### Changes

- Refined auto-scroll behavior in the prompt editor and prompt folder list (reordering/cursor jumps/find match reveal).
- Small UI polish for the find dialog and list chrome (e.g., sidebar sizing/scroll decoration).

### Fixed

- Auto-scroll offset when adding new lines in the prompt editor.
- Prompt editor row resizing regression after overflow changes.
- Repeated hydration event firing.
- Concurrency issue in prompt folder screen loading.

## 0.0.2

### New Features

- Auto-scrolls the virtualized prompt list to keep the focused title/cursor in view while editing.

### Changes

- Sidebar width/resize handle styling and prompt folder icons updated.

### Fixed

- Monaco overlay widgets (suggest/hover) can render above prompt rows without clipping.
- "No suggestions" widget sizing no longer overflows.
- Disabled Monaco's built-in find/replace shortcuts, which broke some visuals. Will re-implement global find/replace soon.
- Reduced scroll jumps in the virtualized prompt list during hydration/resize.

## 0.0.1

### New Features

- Initial Release!
- Workspace selection and setup.
- Familiar, code-like prompt editor.
- Prompt organization through infinite scrolling prompt folders.
- Local JSON prompt files, easily source-controllable.

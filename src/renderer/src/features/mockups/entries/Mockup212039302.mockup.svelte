<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte'
  import type { Action } from 'svelte/action'
  import { SvelteMap, SvelteSet } from 'svelte/reactivity'
  import {
    Archive,
    ArrowRight,
    ArrowUpToLine,
    Ban,
    Check,
    ChevronDown,
    ChevronRight,
    ChevronsDownUp,
    ChevronsUpDown,
    CircleCheckBig,
    CircleDashed,
    Clock,
    Columns3,
    Copy,
    CopyMinus,
    FileText,
    Folder,
    FolderCog,
    FolderOpen,
    GripVertical,
    Layers,
    LayoutGrid,
    LayoutList,
    Library,
    ListTodo,
    Maximize2,
    MoreHorizontal,
    Notebook,
    NotebookPen,
    Pencil,
    Play,
    Plus,
    Scissors,
    Search,
    SearchX,
    Settings,
    Star,
    Trash2,
    type LucideIcon
  } from '@lucide/svelte'
  import * as monaco from 'monaco-editor'
  import { estimateTokenCount } from 'tokenx'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import ButtonBar from '@renderer/common/cthulhu-ui/buttons/ButtonBar.svelte'
  import CopyButton from '@renderer/common/cthulhu-ui/buttons/CopyButton.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import IconButtonBar from '@renderer/common/cthulhu-ui/buttons/IconButtonBar.svelte'
  import InlineTextButton from '@renderer/common/cthulhu-ui/buttons/InlineTextButton.svelte'
  import SplitIconButton from '@renderer/common/cthulhu-ui/buttons/SplitIconButton.svelte'
  import ToolbarButton from '@renderer/common/cthulhu-ui/buttons/ToolbarButton.svelte'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import ManagementDialog from '@renderer/common/cthulhu-ui/dialogs/ManagementDialog.svelte'
  import DropdownPopupSimple, {
    type DropdownPopupItem
  } from '@renderer/common/cthulhu-ui/dropdowns/DropdownPopupSimple.svelte'
  import type { DropdownPopupMoreOptionsItem } from '@renderer/common/cthulhu-ui/dropdowns/DropdownPopupMoreOptions.svelte'
  import FloatingValidationMessage from '@renderer/common/cthulhu-ui/forms/FloatingValidationMessage.svelte'
  import SelectionIndicator from '@renderer/common/cthulhu-ui/forms/SelectionIndicator.svelte'
  import TextInput from '@renderer/common/cthulhu-ui/forms/TextInput.svelte'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import IndentGuideGutter from '@renderer/common/cthulhu-ui/layout/IndentGuideGutter.svelte'
  import PageHeader from '@renderer/common/cthulhu-ui/layout/PageHeader.svelte'
  import ResizeSash from '@renderer/common/cthulhu-ui/layout/ResizeSash.svelte'
  import RotatingChevron from '@renderer/common/cthulhu-ui/layout/RotatingChevron.svelte'
  import Row from '@renderer/common/cthulhu-ui/layout/Row.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import SeparatorDot from '@renderer/common/cthulhu-ui/layout/SeparatorDot.svelte'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import TitleSubtitleStack from '@renderer/common/cthulhu-ui/layout/TitleSubtitleStack.svelte'
  import ButtonBarSelector from '@renderer/common/cthulhu-ui/selectors/ButtonBarSelector.svelte'
  import type { ManagementSelectorPanelItem } from '@renderer/common/cthulhu-ui/selectors/ManagementSelectorPanel.svelte'
  import type { SimpleSelectorButtonItem } from '@renderer/common/cthulhu-ui/selectors/SimpleSelectorButton.svelte'
  import SimpleSelectorButtonWithIntegratedButton from '@renderer/common/cthulhu-ui/selectors/SimpleSelectorButtonWithIntegratedButton.svelte'
  import CopyLayersIcon from '@renderer/common/icons/CopyLayersIcon.svelte'
  import NotebookXIcon from '@renderer/common/icons/NotebookXIcon.svelte'

  // Visual baseline of a work tab's Prompt Collection Screen beside its Tab Collection Sidebar, without the title bar.
  // Controls, menus, and dialogs are composed from the shared cthulhu-ui components and common icons, as the live ones
  // are. Feature components outside cthulhu-ui are recreated locally: the sidebar header and status accordion, prompt-tree
  // rows, the collection header bar, task, note, and category cards, the Add Task divider, attached notes, the workflow selector,
  // category-management, and rename dialog contents, drop indicators, the drag ghost, and the find widget. Plain scroll
  // containers with styled native scrollbars stand in for the live virtual windows. Editors are real Monaco instances. Collection data, copy and status workflows, note separation, drag/drop between both panes,
  // scroll-follow selection, and find are simulated with sample data. No preload, IPC, shell, domain, or feature imports;
  // Show All, the project breadcrumb segment, and Open in editor are inert.

  const NO_TEMPLATE_LABEL = 'No workflow'
  const TEMPLATE_NOT_SELECTED_LABEL = 'Not selected'
  const DAY_MS = 86_400_000

  const MockPromptStatus = {
    Todo: 'Todo',
    InProgress: 'InProgress',
    Completed: 'Completed',
    Backlog: 'Backlog',
    Archived: 'Archived'
  } as const
  type MockPromptStatus = (typeof MockPromptStatus)[keyof typeof MockPromptStatus]

  /** Completed and Archived entries are finalized: they order by finalization time and cannot be reordered. */
  const isFinalStatus = (status: MockPromptStatus) =>
    status === MockPromptStatus.Completed || status === MockPromptStatus.Archived

  /** Status name shown in copy confirmations. */
  const getStatusLabel = (status: MockPromptStatus) =>
    status === MockPromptStatus.InProgress ? 'In Progress' : status

  /** One-click transition integrated into the status control. */
  type MockQuickStatusAction = {
    icon: LucideIcon
    label: string
    hoverVariant: 'neutral' | 'success'
    status: MockPromptStatus
  }

  /** Status choice with its quick transitions, mirroring the live status presentation. */
  type MockStatusItem = SimpleSelectorButtonItem & {
    id: MockPromptStatus
    omitFromMenu?: boolean
    forwardAction?: MockQuickStatusAction
    backwardAction?: MockQuickStatusAction
  }

  const completeAction: MockQuickStatusAction = {
    icon: Check,
    label: 'Complete task',
    hoverVariant: 'success',
    status: MockPromptStatus.Completed
  }

  const statusItems: MockStatusItem[] = [
    {
      id: MockPromptStatus.Todo,
      forwardAction: completeAction,
      backwardAction: { icon: Clock, label: 'Move task to Backlog', hoverVariant: 'neutral', status: MockPromptStatus.Backlog },
      label: 'Todo',
      selectedLabel: 'Todo',
      detail: 'Move back to active todo status',
      icon: CircleDashed,
      iconClass: 'base-status-option-icon-todo',
      variant: 'todo'
    },
    {
      id: MockPromptStatus.InProgress,
      forwardAction: completeAction,
      backwardAction: { icon: CircleDashed, label: 'Set task to Todo', hoverVariant: 'neutral', status: MockPromptStatus.Todo },
      label: 'In Progress',
      detail: 'Mark this task as underway',
      icon: Play,
      iconClass: 'base-status-option-icon-in-progress',
      tone: 'warning',
      variant: 'in-progress'
    },
    {
      id: MockPromptStatus.Backlog,
      forwardAction: { icon: CircleDashed, label: 'Set task to Todo', hoverVariant: 'neutral', status: MockPromptStatus.Todo },
      label: 'Backlog',
      detail: 'Save this task for future work',
      icon: Clock,
      iconClass: 'base-status-option-icon-todo',
      variant: 'todo'
    },
    {
      id: MockPromptStatus.Completed,
      backwardAction: { icon: CircleDashed, label: 'Uncomplete task', hoverVariant: 'neutral', status: MockPromptStatus.Todo },
      label: 'Complete',
      selectedLabel: 'Completed',
      detail: 'Move this task to completed',
      icon: Check,
      iconClass: 'base-status-option-icon-completed',
      tone: 'success',
      variant: 'completed'
    },
    {
      id: MockPromptStatus.Archived,
      omitFromMenu: true,
      label: 'Archived',
      detail: 'Archived tasks must be restored to another status',
      icon: Archive,
      variant: 'archived'
    }
  ]
  const getStatusItem = (status: MockPromptStatus) => statusItems.find((item) => item.id === status)!
  /** Archived stays out of the menu; the separate archive action reaches it. */
  const getStatusMenuItems = (status: MockPromptStatus) =>
    statusItems.filter((item) => item.id !== status && !item.omitFromMenu)

  /** Monaco-backed text: a task or note body, an attached note, or a category's Initial Prompt Text draft. */
  type MockDocument = {
    documentKind: 'entry' | 'attached-note' | 'category-draft'
    fixedHeightPx?: number
    id: string
    minLines?: number
    text: string
  }

  type MockAttachedNote = MockDocument & {
    documentKind: 'attached-note'
    visible: boolean
    isEdited: boolean
    modifiedLabel: string
  }

  type MockTemplateState = 'not-selected' | 'no-template' | 'selected'

  /** A task or a standalone note; notes have no copy, template, or attached-note actions. */
  type MockPrompt = MockDocument & {
    documentKind: 'entry'
    isNote: boolean
    note?: MockAttachedNote
    title: string
    /** Display title while the title is blank: New Task or New Note. */
    fallbackTitle: string
    categoryId: string
    modifiedLabel: string
    finalizedAt: number | null
    status: MockPromptStatus
    templateId: string | null
    templateState: MockTemplateState
    isEdited: boolean
  }

  type MockTemplate = {
    id: string
    title: string
    text: string
  }

  type MockTemplateCategory = {
    id: string
    title: string
    templates: MockTemplate[]
  }

  /** Template collection: uncategorized templates, then one level of categories. */
  type MockTemplateCollection = {
    id: string
    title: string
    templates: MockTemplate[]
    categories: MockTemplateCategory[]
  }

  type MockCategory = {
    id: string
    title: string
    shortDescription: string
    /** Text that new tasks and notes in this category start with. */
    initialPromptText: string
    prompts: MockPrompt[]
    collapsed?: boolean
  }

  type MockCategoryDraft = MockDocument & {
    documentKind: 'category-draft'
    title: string
    shortDescription: string
    hasInteracted: boolean
  }

  type MockPromptOptions = Partial<
    Pick<MockPrompt, 'isNote' | 'isEdited' | 'modifiedLabel' | 'finalizedAt' | 'note' | 'templateId' | 'templateState'>
  >

  const createPrompt = (
    id: string,
    title: string,
    categoryId: string,
    text: string,
    status: MockPromptStatus = MockPromptStatus.Todo,
    options: MockPromptOptions = {}
  ): MockPrompt => ({
    documentKind: 'entry',
    id,
    isNote: false,
    title,
    fallbackTitle: options.isNote ? 'New Note' : 'New Task',
    categoryId,
    modifiedLabel: 'Updated today',
    isEdited: false,
    finalizedAt: isFinalStatus(status) ? Date.now() : null,
    status,
    templateId: null,
    templateState: options.templateId ? 'selected' : 'not-selected',
    text,
    ...options
  })

  const createAttachedNote = (
    id: string,
    text: string,
    options: Partial<Pick<MockAttachedNote, 'visible' | 'isEdited' | 'modifiedLabel'>> = {}
  ): MockAttachedNote => ({
    documentKind: 'attached-note',
    id,
    text,
    minLines: 1,
    visible: true,
    isEdited: false,
    modifiedLabel: 'Updated today',
    ...options
  })

  const templateCollections: MockTemplateCollection[] = [
    {
      id: 'product-templates',
      title: 'Product Planning',
      templates: [
        { id: 'turn-notes-into-requirements', title: 'Turn Notes into Requirements', text: 'Turn these notes into specific requirements and acceptance criteria.\n\n[[PROMPT_TEXT]]\n\nSeparate required behavior from optional polish, and list open questions last.' },
        { id: 'draft-implementation-plan', title: 'Draft Implementation Plan', text: '## Planning\n\nCreate a repository-grounded implementation plan before writing any code.\n\n[[PROMPT_TEXT]]\n\n- Name every file you expect to change.\n- Include focused validation for each step.\n- Stop and ask if a requirement is ambiguous.' },
        { id: 'write-feature-brief', title: 'Write Feature Brief', text: 'Write a one-page feature brief covering the problem, the proposed behavior, and what is out of scope.\n\n[[PROMPT_TEXT]]' }
      ],
      categories: [
        {
          id: 'implementation-templates',
          title: 'Implementation',
          templates: [
            { id: 'implement-approved-change', title: 'Implement Approved Change', text: 'Implement this approved change using the repository conventions.\n\n[[PROMPT_TEXT]]\n\nRun the relevant checks and report the outcome.' },
            { id: 'add-regression-coverage', title: 'Add Regression Coverage', text: 'Add focused regression coverage for the following behavior.\n\n[[PROMPT_TEXT]]\n\nAssert the visible user flow before implementation details.' },
            { id: 'implement-behind-flag', title: 'Implement Behind a Feature Flag', text: 'Implement the change below behind a feature flag that defaults to off.\n\n[[PROMPT_TEXT]]\n\nDocument how to enable the flag locally.' }
          ]
        }
      ]
    },
    {
      id: 'review-templates',
      title: 'Code Review',
      templates: [
        { id: 'review-completed-change', title: 'Review Completed Change', text: 'Review the following change for concrete defects.\n\n[[PROMPT_TEXT]]\n\nInclude file locations and reproduction steps for each finding.' },
        { id: 'review-security', title: 'Review for Security Issues', text: 'Review this change for injection, unsafe IPC, and secrets handling problems.\n\n[[PROMPT_TEXT]]\n\nRank findings by severity.' }
      ],
      categories: [
        {
          id: 'handoff-templates',
          title: 'Handoff',
          templates: [
            { id: 'prepare-final-handoff', title: 'Prepare Final Handoff', text: 'Summarize the outcome, changed files, and verification results.\n\n[[PROMPT_TEXT]]' },
            { id: 'update-developer-docs', title: 'Update Developer Documentation', text: 'Update the developer documentation for this change.\n\n[[PROMPT_TEXT]]\n\nKeep the guidance specific to this repository.' }
          ]
        }
      ]
    },
    {
      id: 'debugging-workflows',
      title: 'Debugging',
      templates: [
        { id: 'reproduce-and-isolate', title: 'Reproduce and Isolate Bug', text: 'Reproduce the bug below with the smallest possible set of steps.\n\n[[PROMPT_TEXT]]\n\nDo not change any code until the reproduction is reliable.' },
        { id: 'trace-root-cause', title: 'Trace Root Cause', text: 'Trace the following failure back to its root cause.\n\n[[PROMPT_TEXT]]\n\nExplain the chain of events and point to the exact line where behavior diverges.' },
        { id: 'fix-with-failing-test', title: 'Fix with a Failing Test First', text: 'Write a failing test that captures this bug, then fix it.\n\n[[PROMPT_TEXT]]' }
      ],
      categories: [
        {
          id: 'performance-workflows',
          title: 'Performance',
          templates: [
            { id: 'profile-slow-interaction', title: 'Profile a Slow Interaction', text: 'Profile the interaction below and report the three most expensive frames.\n\n[[PROMPT_TEXT]]' },
            { id: 'reduce-render-work', title: 'Reduce Render Work', text: 'Reduce unnecessary render work in the following area without changing behavior.\n\n[[PROMPT_TEXT]]' }
          ]
        }
      ]
    },
    {
      id: 'refactoring-workflows',
      title: 'Refactoring',
      templates: [
        { id: 'extract-shared-component', title: 'Extract Shared Component', text: 'Extract the repeated markup below into a shared component.\n\n[[PROMPT_TEXT]]\n\nUpdate every call site in the same change.' },
        { id: 'remove-dead-code', title: 'Remove Dead Code', text: 'Find and remove code that is no longer reachable.\n\n[[PROMPT_TEXT]]' },
        { id: 'simplify-without-behavior-change', title: 'Simplify Without Behavior Change', text: 'Simplify the code below. Behavior must stay exactly the same.\n\n[[PROMPT_TEXT]]' }
      ],
      categories: []
    },
    {
      id: 'testing-workflows',
      title: 'Testing',
      templates: [
        { id: 'write-playwright-scenario', title: 'Write Playwright Scenario', text: 'Write a Playwright scenario for the flow below using the existing test helpers.\n\n[[PROMPT_TEXT]]' },
        { id: 'expand-vitest-coverage', title: 'Expand Vitest Coverage', text: 'Expand the Vitest coverage for this module, focusing on edge cases.\n\n[[PROMPT_TEXT]]' }
      ],
      categories: [
        {
          id: 'stability-workflows',
          title: 'Stability',
          templates: [
            { id: 'stabilize-flaky-test', title: 'Stabilize Flaky Test', text: 'Find out why this test is flaky and make it deterministic.\n\n[[PROMPT_TEXT]]' },
            { id: 'investigate-ci-failure', title: 'Investigate CI Failure', text: 'Investigate the CI failure below and explain whether it is a real regression.\n\n[[PROMPT_TEXT]]' }
          ]
        }
      ]
    },
    {
      id: 'release-workflows',
      title: 'Releases',
      templates: [
        { id: 'draft-release-notes', title: 'Draft Release Notes', text: 'Draft user-facing release notes for the changes below.\n\n[[PROMPT_TEXT]]' },
        { id: 'patch-older-release', title: 'Patch an Older Release', text: 'Backport the fix below to the older release branch.\n\n[[PROMPT_TEXT]]' },
        { id: 'promote-prerelease', title: 'Promote Prerelease to Stable', text: 'Promote the current prerelease to stable and verify the update feed.\n\n[[PROMPT_TEXT]]' }
      ],
      categories: []
    },
    {
      id: 'research-workflows',
      title: 'Research',
      templates: [
        { id: 'compare-libraries', title: 'Compare Libraries', text: 'Compare the libraries below for bundle size, maintenance, and API fit.\n\n[[PROMPT_TEXT]]' },
        { id: 'explore-unfamiliar-code', title: 'Explore Unfamiliar Code', text: 'Walk through the code below and explain how its pieces fit together.\n\n[[PROMPT_TEXT]]' },
        { id: 'summarize-api-changes', title: 'Summarize API Changes', text: 'Summarize the breaking and notable API changes between these versions.\n\n[[PROMPT_TEXT]]' }
      ],
      categories: []
    },
    {
      id: 'documentation-workflows',
      title: 'Documentation',
      templates: [
        { id: 'explain-architecture', title: 'Explain Architecture', text: 'Write an architecture overview of the area below for a new contributor.\n\n[[PROMPT_TEXT]]' },
        { id: 'write-readme-section', title: 'Write README Section', text: 'Write a README section for the feature below.\n\n[[PROMPT_TEXT]]' }
      ],
      categories: []
    }
  ]
  const allTemplates = templateCollections.flatMap((collection) => [
    ...collection.templates,
    ...collection.categories.flatMap((category) => category.templates)
  ])

  /** Metadata label for a task's template decision. */
  const getTemplateLabel = (prompt: MockPrompt) =>
    prompt.templateState === 'not-selected'
      ? TEMPLATE_NOT_SELECTED_LABEL
      : (allTemplates.find((template) => template.id === prompt.templateId)?.title ?? NO_TEMPLATE_LABEL)

  /** Text a copy writes: the task wrapped by its selected template, or the task as written. */
  const getCopyText = (prompt: MockPrompt) => {
    const template = prompt.templateState === 'selected'
      ? allTemplates.find((item) => item.id === prompt.templateId)
      : undefined
    return template ? template.text.replaceAll('[[PROMPT_TEXT]]', prompt.text) : prompt.text
  }

  let rootPrompts = $state<MockPrompt[]>([
    createPrompt(
      'base-discovery',
      'Map the current implementation',
      'base-root',
      [
        'Inspect the existing implementation and summarize the relevant components, data flow, and tests.',
        '',
        'Call out constraints that the change must preserve.'
      ].join('\n'),
      MockPromptStatus.InProgress,
      {
        note: createAttachedNote(
          'base-discovery-note',
          '## Investigation notes\n\nThe collection screen owns the editing workflow; the sidebar handles navigation.\nKeep keyboard focus in the current editor when reordering tasks.'
        )
      }
    ),
    createPrompt(
      'base-requirements',
      'Turn notes into requirements',
      'base-root',
      [
        'Convert the supplied product notes into a concise implementation checklist.',
        '',
        'Separate required behavior from optional polish.'
      ].join('\n'),
      MockPromptStatus.Todo,
      {
        isEdited: true,
        templateState: 'no-template',
        note: createAttachedNote(
          'base-requirements-note',
          'Confirm the acceptance criteria with the product owner.\nKeep optional polish out of the initial implementation.',
          { visible: false, modifiedLabel: 'Updated yesterday' }
        )
      }
    ),
    createPrompt(
      'base-kickoff-note',
      'Kickoff decisions',
      'base-root',
      [
        '## Decisions',
        '',
        '- Notification settings ship on the existing preferences page.',
        '- Email digests stay out of scope for this release.',
        '- Design review happens before the settings panel is wired up.'
      ].join('\n'),
      MockPromptStatus.Todo,
      { isNote: true, modifiedLabel: 'Updated yesterday' }
    ),
    createPrompt(
      'base-plan',
      'Draft an implementation plan',
      'base-root',
      [
        '## Implementation plan',
        '',
        'Create an implementation plan grounded in the current repository.',
        '',
        '- Identify the components and data boundaries affected by the change.',
        '- Preserve keyboard navigation and focus behavior.',
        '- Include the files to change and focused verification for each step.',
        '',
        'Return a checklist with concrete acceptance criteria.'
      ].join('\n'),
      MockPromptStatus.Todo,
      { templateId: 'draft-implementation-plan', modifiedLabel: 'Updated yesterday' }
    ),
    createPrompt(
      'base-review',
      'Review the completed change',
      'base-root',
      [
        'Review the completed change for user-visible regressions, missing edge cases, and unnecessary complexity.',
        '',
        'Report only concrete findings.'
      ].join('\n'),
      MockPromptStatus.Completed,
      {
        templateId: 'review-completed-change',
        finalizedAt: Date.now() - DAY_MS,
        modifiedLabel: 'Updated yesterday',
        note: createAttachedNote(
          'base-review-note',
          'Review complete. Keyboard navigation and category expansion verified.\nFollow-up: check the compact toolbar at smaller window widths.',
          { modifiedLabel: 'Updated yesterday' }
        )
      }
    ),
    createPrompt(
      'base-docs',
      'Update developer documentation',
      'base-root',
      [
        'Update the relevant developer documentation to match the implemented behavior.',
        '',
        'Keep the guidance specific to this repository.'
      ].join('\n'),
      MockPromptStatus.Backlog,
      { templateState: 'no-template' }
    ),
    createPrompt(
      'base-ideas-note',
      'Follow-up ideas',
      'base-root',
      'Per-channel quiet hours.\nA digest preview before saving.\nImport settings from another workspace member.',
      MockPromptStatus.Backlog,
      { isNote: true, modifiedLabel: 'Updated 3 days ago' }
    ),
    createPrompt(
      'base-handoff',
      'Prepare the final handoff',
      'base-root',
      [
        'Prepare a short handoff with the outcome, changed files, and verification results.',
        '',
        'Mention any remaining risk explicitly.'
      ].join('\n'),
      MockPromptStatus.Archived,
      { templateId: 'prepare-final-handoff', finalizedAt: Date.now() - 3 * DAY_MS, modifiedLabel: 'Updated 4 days ago' }
    ),
    createPrompt(
      'base-audit',
      'Audit the current settings flow',
      'base-root',
      [
        'Walk through the current settings flow and list every screen, field, and saved value.',
        '',
        'Note any field that saves without validation.'
      ].join('\n'),
      MockPromptStatus.Completed,
      { templateState: 'no-template', finalizedAt: Date.now() - 2 * DAY_MS, modifiedLabel: 'Updated 2 days ago' }
    )
  ])

  let categories = $state<MockCategory[]>([
    {
      id: 'base-implementation',
      title: 'Implementation',
      shortDescription: 'Build approved product changes.',
      initialPromptText: 'Implement the following change using the existing architecture and shared UI components.\n\n',
      prompts: [
        createPrompt(
          'base-build',
          'Implement the approved change',
          'base-implementation',
          [
            'Implement the approved change using the existing architecture and shared UI components.',
            '',
            'Keep the patch focused and preserve unrelated work in the tree.'
          ].join('\n'),
          MockPromptStatus.InProgress,
          { templateId: 'implement-approved-change' }
        ),
        createPrompt(
          'base-settings-api',
          'Wire the notification settings API',
          'base-implementation',
          [
            'Add the notification settings endpoints behind the existing preferences service.',
            '',
            '- Validate every field before saving.',
            '- Return the saved settings so the client can refresh its cache.'
          ].join('\n'),
          MockPromptStatus.Todo,
          { isEdited: true }
        ),
        createPrompt(
          'base-api-note',
          'API contract notes',
          'base-implementation',
          'GET and PUT /api/preferences/notifications.\nUnknown channels return 422 with the field name.',
          MockPromptStatus.Todo,
          { isNote: true }
        ),
        createPrompt(
          'base-settings-panel',
          'Build the notification settings panel',
          'base-implementation',
          [
            'Build the notification settings panel using the shared form controls.',
            '',
            'Disable Save until a field changes and show inline validation errors.'
          ].join('\n'),
          MockPromptStatus.Todo,
          { templateState: 'no-template', modifiedLabel: 'Updated yesterday' }
        )
      ]
    },
    {
      id: 'base-verification',
      title: 'Verification',
      shortDescription: 'Validate behavior and release readiness.',
      initialPromptText: 'Verify the following behavior and report each concrete failure.\n\n',
      collapsed: true,
      prompts: [
        createPrompt('base-regression', 'Add focused regression coverage', 'base-verification',
          'Assert the visible user flow before implementation details.', MockPromptStatus.Todo,
          { templateId: 'add-regression-coverage' }),
        createPrompt('base-backlog', 'Explore follow-up improvements', 'base-verification',
          'Collect follow-up ideas after validating the current change.', MockPromptStatus.Backlog),
        createPrompt('base-completed', 'Verify the release checklist', 'base-verification',
          'Confirm the release checklist matches the delivered behavior.', MockPromptStatus.Completed,
          { templateState: 'no-template' }),
        createPrompt('base-archived', 'Retire the earlier approach', 'base-verification',
          'Keep the earlier design notes available for reference.', MockPromptStatus.Archived,
          { templateState: 'no-template', finalizedAt: Date.now() - 5 * DAY_MS })
      ]
    },
    {
      id: 'base-release',
      title: 'Release preparation',
      shortDescription: 'Ready for the next release cycle.',
      initialPromptText: 'Prepare release notes for the following change.\n\n',
      prompts: []
    }
  ])

  /** Header filters list category workflows before finalized groups, like the live status registry. */
  const groups = ['Active', 'Backlog', 'Completed', 'Archived'] as const
  type MockGroup = (typeof groups)[number]
  type MockFinalGroup = 'Completed' | 'Archived'
  const isFinalGroup = (group: MockGroup): group is MockFinalGroup =>
    group === 'Completed' || group === 'Archived'
  let screenMode = $state<MockGroup>('Active')
  /** Project that owns this collection, shown first in the breadcrumb. */
  const projectName = 'Customer Portal'
  /** Other collections in the project, which the rename dialog keeps names unique against. */
  const otherCollectionNames = ['Release Planning', 'Support Follow-ups']
  let rootTitle = $state('Product Work')
  let findOpen = $state(false)
  let findQuery = $state('')
  let findIndex = $state(0)
  let findNavigated = $state(false)
  let findInput = $state<HTMLTextAreaElement | null>(null)
  let viewport = $state<HTMLDivElement | null>(null)
  let viewportHeight = $state(0)
  let breadcrumbCategoryId = $state<string | null>(null)
  const mountedEditors = new SvelteMap<string, monaco.editor.IStandaloneCodeEditor>()
  const editorFindDecorations = new SvelteMap<string, monaco.editor.IEditorDecorationsCollection>()
  // Local view states retain each editor's caret when a note or category is hidden.
  const editorViewStates = new SvelteMap<string, monaco.editor.ICodeEditorViewState>()
  const editorHeightSync = new SvelteMap<string, () => void>()
  const noteHeights = new SvelteMap<string, number>()
  const isFinalMode = $derived(screenMode === 'Completed' || screenMode === 'Archived')
  const allPrompts = $derived([...rootPrompts, ...categories.flatMap((category) => category.prompts)])
  const matchesGroup = (prompt: MockPrompt, group = screenMode) => group === 'Active'
    ? prompt.status === MockPromptStatus.Todo || prompt.status === MockPromptStatus.InProgress
    : prompt.status === group
  const finalizedPrompts = $derived(allPrompts.filter((prompt) => matchesGroup(prompt))
    .sort((left, right) => (right.finalizedAt ?? 0) - (left.finalizedAt ?? 0)))
  const breadcrumbCategory = $derived(isFinalMode ? null : categories.find((category) => category.id === breadcrumbCategoryId))
  const getDisplayTitle = (prompt: MockPrompt) => prompt.title.trim() || prompt.fallbackTitle
  const getCountLabel = (count: number) => `${count} ${count === 1 ? 'task' : 'tasks'}`

  // ---- Find in Collection ----
  // Derived search sections follow the visible entry order in the selected status group.
  const findSections = $derived.by(() => {
    const promptSections = (prompts: MockPrompt[]) => prompts.flatMap((prompt) => [
      { id: prompt.id, categoryId: prompt.categoryId, field: 'title', text: prompt.title },
      { id: prompt.id, categoryId: prompt.categoryId, field: 'text', text: prompt.text }
    ])
    return isFinalMode ? promptSections(finalizedPrompts) : [
      ...promptSections(visiblePrompts(rootPrompts)),
      ...categories.flatMap((category) => promptSections(visiblePrompts(category.prompts)))
    ]
  })
  const findMatches = $derived.by(() => {
    if (!findQuery) return []
    const query = findQuery.toLowerCase()
    return findSections.flatMap((section) => {
      const matches: (typeof section & { offset: number })[] = []
      const text = section.text.toLowerCase()
      for (let offset = text.indexOf(query); offset !== -1; offset = text.indexOf(query, offset + query.length)) {
        matches.push({ ...section, offset })
      }
      return matches
    })
  })
  // Derived decorations track the current occurrence without taking focus from the find field.
  const activeFindMatch = $derived(findOpen && findNavigated ? findMatches[findIndex] : undefined)
  const getTitleMatches = (prompt: MockPrompt) => findOpen
    ? findMatches.filter((match) => match.id === prompt.id && match.field === 'title')
    : []
  const revealFindMatch = (direction: number) => {
    if (!findMatches.length) return
    findIndex = (findIndex + (findNavigated ? direction : direction < 0 ? -1 : 0) + findMatches.length) % findMatches.length
    findNavigated = true
    const match = findMatches[findIndex]
    const category = categories.find((item) => item.id === match.categoryId)
    if (category && !isFinalMode) {
      category.collapsed = false
    }
    // Wait for a collapsed section's local editor to mount before revealing the exact match.
    window.requestAnimationFrame(() => {
      const target = document.getElementById(`base-card-${match.id}`)
      target?.scrollIntoView({ block: 'center' })
      if (match.field === 'title') {
        const input = target?.querySelector('input')
        const highlight = target?.querySelector<HTMLElement>('[data-current="true"]')
        if (input && highlight) {
          input.scrollLeft = Math.max(0, highlight.offsetLeft + highlight.offsetWidth - input.clientWidth)
          syncTitleHighlightScroll(input)
        }
      } else {
        const editor = mountedEditors.get(match.id)
        const model = editor?.getModel()
        if (editor && model) {
          const start = model.getPositionAt(match.offset)
          const end = model.getPositionAt(match.offset + findQuery.length)
          const range = new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column)
          editor.revealRangeInCenter(range)
        }
      }
    })
  }
  // Side effect: focus the collection-wide find field when it appears.
  $effect(() => { if (findInput) { findInput.focus(); findInput.select() } })
  // Side effect: query edits restart at the first result without scrolling; Enter, F3, and the arrows navigate.
  $effect(() => {
    void findQuery
    void findMatches.length
    if (findOpen) untrack(() => {
      findIndex = 0
      findNavigated = false
    })
  })
  // Side effect: decorate all mounted editor matches, including editors mounted by category expansion.
  $effect(() => {
    for (const [id, decorations] of editorFindDecorations) {
      const model = mountedEditors.get(id)?.getModel()
      if (!model) continue
      decorations.set(findOpen ? findMatches.filter((match) => match.id === id && match.field === 'text').map((match) => {
        const start = model.getPositionAt(match.offset)
        const end = model.getPositionAt(match.offset + findQuery.length)
        const isCurrent = match === activeFindMatch
        return {
          range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
          options: { className: isCurrent ? 'base-editor-find-current' : 'base-editor-find-match' }
        }
      }) : [])
    }
  })
  const syncTitleHighlightScroll = (input: HTMLInputElement) => {
    const mirror = input.parentElement?.querySelector<HTMLElement>('.base-title-mirror')
    if (mirror) mirror.style.transform = `translateX(${-input.scrollLeft}px)`
  }
  /** The breadcrumb names the category whose section starts above this point, 84px below the viewport top. */
  const updateBreadcrumb = () => {
    if (!viewport || isFinalMode) { breadcrumbCategoryId = null; return }
    const sampleY = viewport.getBoundingClientRect().top + 84
    let categoryId: string | null = null
    for (const section of viewport.querySelectorAll<HTMLElement>('[data-category-id]')) {
      if (section.getBoundingClientRect().top <= sampleY) categoryId = section.dataset.categoryId ?? null
    }
    breadcrumbCategoryId = categoryId
  }

  // ---- Status groups ----
  /** Each status group's last scroll offset, restored when the screen returns to that group. */
  const scrollTopByMode: Partial<Record<MockGroup, number>> = {}
  /** Status groups in visit order, used to leave a finalized group when its sidebar section is hidden. */
  let modeHistory: MockGroup[] = ['Active']

  /** Shows a status group and its sidebar section, then restores that group's scroll offset (live setScreenMode). */
  const setScreenMode = async (group: MockGroup) => {
    if (isFinalGroup(group) && !shownFinalGroups[group]) {
      shownFinalGroups[group] = true
      toggledAccordionHeights = null
    }
    if (!accordionSections[group].expanded) {
      accordionSections[group].expanded = true
      toggledAccordionHeights = null
    }
    modeHistory = [group, ...modeHistory.filter((mode) => mode !== group)]
    if (group === screenMode) return
    screenMode = group
    breadcrumbCategoryId = null
    isSelectionManual = false
    // Side effect: restore the next group's offset after its rows replace the previous group's rows.
    await tick()
    if (viewport) viewport.scrollTop = scrollTopByMode[group] ?? 0
    followMidlineRow()
    updateBreadcrumb()
  }

  /** Header filters keep the collection header at its current offset in the next status group. */
  const selectGroup = (group: MockGroup) => {
    if (group !== screenMode && viewport) scrollTopByMode[group] = viewport.scrollTop
    void setScreenMode(group)
  }
  const visiblePrompts = (prompts: MockPrompt[], group: MockGroup = screenMode) =>
    prompts.filter((prompt) => matchesGroup(prompt, group))
  const getCategoryPrompts = (categoryId: string) =>
    categories.find((category) => category.id === categoryId)?.prompts ?? rootPrompts
  const removePrompt = (prompt: MockPrompt) => {
    rootPrompts = rootPrompts.filter((item) => item.id !== prompt.id)
    for (const category of categories) category.prompts = category.prompts.filter((item) => item.id !== prompt.id)
  }

  // ---- Shared confirmation dialog ----
  type MockConfirmation = {
    title: string
    subtitle?: string
    description: string
    confirmText: string
    variant?: 'destructive' | 'informational'
    icon?: LucideIcon
    closeOnOutsideClick?: boolean
    typedConfirmationAction?: string
    onconfirm: () => void
    oncancel?: () => void
  }
  /** Last requested confirmation; it stays set while the dialog animates closed. */
  let confirmation = $state<MockConfirmation | null>(null)
  let isConfirmationOpen = $state(false)
  const openConfirmation = (next: MockConfirmation) => {
    confirmation = next
    isConfirmationOpen = true
  }

  /** Blank entries delete immediately; others confirm first, like the live title row. */
  const requestPromptDelete = (prompt: MockPrompt) => {
    if (!prompt.title.trim() && !prompt.text.trim()) { removePrompt(prompt); return }
    const itemLabel = prompt.isNote ? 'Note' : 'Task'
    openConfirmation({
      title: `Delete ${itemLabel}`,
      description: `Are you sure you want to permanently delete this ${itemLabel.toLowerCase()}?`,
      confirmText: 'Delete',
      onconfirm: () => removePrompt(prompt)
    })
  }

  /** Inserts a blank task or note in the displayed workflow, starting with its category's initial text. */
  const addPrompt = (category?: MockCategory, afterId?: string, isNote = false): MockPrompt => {
    const prompts = category ? category.prompts : rootPrompts
    const prompt = createPrompt(window.crypto.randomUUID(), '', category?.id ?? 'base-root', category?.initialPromptText ?? '',
      screenMode === 'Backlog' ? MockPromptStatus.Backlog : MockPromptStatus.Todo, { isNote })
    prompts.splice(afterId ? prompts.findIndex((item) => item.id === afterId) + 1 : 0, 0, prompt)
    return prompt
  }

  /** Focuses a new entry's body with the caret after its initial text, unless the user focused elsewhere meanwhile. */
  const focusNewPrompt = (prompt: MockPrompt, focusedBeforeCreation: Element | null) => {
    const focused = document.activeElement
    if (focused && focused !== document.body && focused !== focusedBeforeCreation) return
    focusEditorAtEdge(mountedEditors.get(prompt.id), 'end')
  }

  /** Divider creation selects the new entry, keeps it in view, and focuses its body. */
  const addPromptFromDivider = async (category?: MockCategory, afterId?: string, isNote = false) => {
    const focusedBeforeCreation = document.activeElement
    const prompt = addPrompt(category, afterId, isNote)
    selection = { kind: 'prompt', id: prompt.id }
    isSelectionManual = true
    // Side effect: wait for the new card and its Monaco editor to mount before focusing it.
    await tick()
    revealInScreenMinimal(document.getElementById(`base-card-${prompt.id}`))
    focusNewPrompt(prompt, focusedBeforeCreation)
  }

  // ---- Screen selection mirrored by the sidebar tree ----
  type MockSelection = { kind: 'header' } | { kind: 'prompt' | 'category'; id: string }
  /** Screen row highlighted in the matching status tree, like the live prompt-navigation selection. */
  let selection = $state<MockSelection>({ kind: 'header' })
  /** Tree, breadcrumb, and creation selections hold until the user scrolls the screen again. */
  let isSelectionManual = false
  /** Replays the task rail's violet wash after a tree click. */
  let navigationHighlight = $state<{ promptId: string; generation: number } | null>(null)
  let navigationHighlightGeneration = 0
  /** Live reading midline: 35% down the viewport, used by scroll tracking and task navigation. */
  const MIDLINE_RATIO = 0.35
  /** Midline placement never leaves less than 10% of the viewport above a row. */
  const MIDLINE_MINIMUM_TOP_RATIO = 0.1
  /** Every placement keeps at least 20px above the row. */
  const MINIMUM_ROW_TOP_OFFSET_PX = 20
  /** Categories open 80px below the viewport top. */
  const CATEGORY_TOP_OFFSET_PX = 80

  /** Selects the header near the top, otherwise the header, category, or card under the reading midline. */
  const followMidlineRow = () => {
    if (!viewport) return
    if (viewport.scrollTop < 1) {
      selection = { kind: 'header' }
      return
    }
    const midlineY = viewport.getBoundingClientRect().top + viewport.clientHeight * MIDLINE_RATIO
    let nearest: HTMLElement | null = null
    let nearestDistance = Number.POSITIVE_INFINITY
    for (const row of viewport.querySelectorAll<HTMLElement>('[data-follow-row]')) {
      const rect = row.getBoundingClientRect()
      const distance = midlineY < rect.top ? rect.top - midlineY : midlineY > rect.bottom ? midlineY - rect.bottom : 0
      if (distance < nearestDistance) {
        nearest = row
        nearestDistance = distance
      }
    }
    if (!nearest) return
    const kind = nearest.dataset.followRow
    const id = nearest.dataset.followId ?? ''
    if (kind === 'header') selection = { kind: 'header' }
    else if (kind === 'prompt' || kind === 'category') selection = { kind, id }
  }

  /** User scrolling releases a held selection and follows the midline row again. */
  const releaseManualSelection = () => {
    if (!isSelectionManual) return
    isSelectionManual = false
    followMidlineRow()
  }

  // Side effect: wheel input and presses on the screen's own scrollbar count as user scrolling.
  const releaseSelectionOnUserScroll = (node: HTMLElement) => {
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target === node) releaseManualSelection()
    }
    node.addEventListener('wheel', releaseManualSelection, { passive: true })
    node.addEventListener('pointerdown', handlePointerDown)
    return {
      destroy() {
        node.removeEventListener('wheel', releaseManualSelection)
        node.removeEventListener('pointerdown', handlePointerDown)
      }
    }
  }

  /** Places a row at its preferred top offset, reduced to center a tall row, but at least 20px from the top. */
  const placeRowInScreen = (element: HTMLElement | null, getPreferredTopPx: (viewportHeightPx: number, rowHeightPx: number) => number) => {
    if (!element || !viewport) return
    const rect = element.getBoundingClientRect()
    const viewportHeightPx = viewport.clientHeight
    const topPx = Math.max(
      MINIMUM_ROW_TOP_OFFSET_PX,
      Math.min(getPreferredTopPx(viewportHeightPx, rect.height), (viewportHeightPx - rect.height) / 2)
    )
    viewport.scrollTop += rect.top - viewport.getBoundingClientRect().top - topPx
  }

  /** Centers a card on the reading midline, held at least 10% of the viewport below the top. */
  const revealPromptInScreen = (element: HTMLElement | null) =>
    placeRowInScreen(element, (viewportHeightPx, rowHeightPx) =>
      Math.max(viewportHeightPx * MIDLINE_RATIO - rowHeightPx / 2, viewportHeightPx * MIDLINE_MINIMUM_TOP_RATIO))

  /** Aligns a category card 80px below the viewport top. */
  const revealCategoryInScreen = (element: HTMLElement | null) =>
    placeRowInScreen(element, () => CATEGORY_TOP_OFFSET_PX)

  /** Scrolls only far enough to show the nearer edge of a row. */
  const revealInScreenMinimal = (element: HTMLElement | null) => {
    if (!element || !viewport) return
    const rect = element.getBoundingClientRect()
    const viewportRect = viewport.getBoundingClientRect()
    if (rect.top < viewportRect.top) viewport.scrollTop -= viewportRect.top - rect.top
    else if (rect.bottom > viewportRect.bottom) viewport.scrollTop += Math.min(rect.bottom - viewportRect.bottom, rect.top - viewportRect.top)
  }

  /** Returns the screen and tree to the collection header. */
  const goToTop = () => {
    selection = { kind: 'header' }
    isSelectionManual = true
    viewport?.scrollTo({ top: 0 })
  }

  /** Reveals an entry from its tree row, switching to the row's status group and expanding its category first. */
  const navigateToPrompt = async (group: MockGroup, prompt: MockPrompt) => {
    await setScreenMode(group)
    const category = categories.find((item) => item.id === prompt.categoryId)
    if (category && !isFinalGroup(group)) category.collapsed = false
    selection = { kind: 'prompt', id: prompt.id }
    isSelectionManual = true
    navigationHighlight = { promptId: prompt.id, generation: ++navigationHighlightGeneration }
    // Side effect: wait for an expanded category's cards to mount before measuring the target.
    await tick()
    revealPromptInScreen(document.getElementById(`base-card-${prompt.id}`))
  }

  /** Opens a category from its context menu: expands it in both panes and aligns its card near the top. */
  const openCategory = async (group: MockGroup, category: MockCategory) => {
    await setScreenMode(group)
    category.collapsed = false
    treeCollapsedCategoryIds.delete(category.id)
    selection = { kind: 'category', id: category.id }
    isSelectionManual = true
    // Side effect: wait for the expanded category before aligning its card.
    await tick()
    revealCategoryInScreen(document.getElementById(`base-category-card-${category.id}`))
  }

  /** Creates a task at the top of the collection or a category from the tree, then reveals and focuses it. */
  const addPromptFromTree = async (group: MockGroup, category?: MockCategory) => {
    const focusedBeforeCreation = document.activeElement
    await setScreenMode(group)
    if (category) {
      category.collapsed = false
      treeCollapsedCategoryIds.delete(category.id)
    }
    const prompt = addPrompt(category)
    selection = { kind: 'prompt', id: prompt.id }
    isSelectionManual = true
    // Side effect: wait for the new card and its Monaco editor to mount before revealing and focusing it.
    await tick()
    revealPromptInScreen(document.getElementById(`base-card-${prompt.id}`))
    focusNewPrompt(prompt, focusedBeforeCreation)
  }
  const movePrompt = (prompt: MockPrompt, direction: number) => {
    const sections = [
      { id: 'base-root', prompts: rootPrompts },
      ...categories.map((category) => ({ id: category.id, prompts: category.prompts }))
    ]
    const sectionIndex = sections.findIndex((section) => section.id === prompt.categoryId)
    const prompts = sections[sectionIndex].prompts
    const visible = visiblePrompts(prompts)
    const target = visible[visible.indexOf(prompt) + direction]
    if (target) {
      const targetIndex = prompts.indexOf(target)
      prompts.splice(prompts.indexOf(prompt), 1)
      prompts.splice(targetIndex, 0, prompt)
      return
    }
    // The live shortcuts cross category boundaries, including empty categories.
    const destination = sections[sectionIndex + direction]
    if (!destination) return
    prompts.splice(prompts.indexOf(prompt), 1)
    prompt.categoryId = destination.id
    const lastVisible = visiblePrompts(destination.prompts).at(-1)
    const insertionIndex = direction < 0 && lastVisible
      ? destination.prompts.indexOf(lastVisible) + 1
      : 0
    destination.prompts.splice(insertionIndex, 0, prompt)
    const category = categories.find((item) => item.id === destination.id)
    if (category) category.collapsed = false
  }

  // ---- Attached notes ----
  /** Adds a visible attached note and focuses it once its Monaco host mounts. */
  const addAttachedNote = async (prompt: MockPrompt) => {
    const id = window.crypto.randomUUID()
    prompt.note = createAttachedNote(id, '')
    // Side effect: focus only newly added notes after their local Monaco host mounts.
    await tick()
    mountedEditors.get(id)?.focus()
  }

  /** Deletes blank notes immediately and confirms deletion for notes with text. */
  const requestNoteDelete = (prompt: MockPrompt) => {
    if (!prompt.note?.text.trim()) {
      prompt.note = undefined
      return
    }
    openConfirmation({
      title: 'Delete Attached Note',
      description: 'Are you sure you want to permanently delete this attached note?',
      confirmText: 'Delete',
      onconfirm: () => { prompt.note = undefined }
    })
  }

  /** Separate Note: the note becomes an untitled standalone note right after its task, in the task's status and category. */
  const separateNote = (prompt: MockPrompt) => {
    const note = prompt.note
    if (!note) return
    const id = window.crypto.randomUUID()
    // The standalone note's editor inherits the attached editor's caret and scroll.
    const viewState = mountedEditors.get(note.id)?.saveViewState()
    if (viewState) editorViewStates.set(id, viewState)
    const prompts = getCategoryPrompts(prompt.categoryId)
    const standaloneNote = createPrompt(id, '', prompt.categoryId, note.text, prompt.status, { isNote: true, isEdited: true })
    standaloneNote.finalizedAt = prompt.finalizedAt
    prompt.note = undefined
    prompts.splice(prompts.indexOf(prompt) + 1, 0, standaloneNote)
  }

  // Side effect: capture move shortcuts before Monaco handles them, retaining the active field and caret.
  const promptMoveShortcuts = (node: HTMLElement, prompt: MockPrompt) => {
    const keydown = async (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey ||
          !['ArrowUp', 'ArrowDown'].includes(event.key)) return
      const focusedElement = window.document.activeElement as HTMLElement | null
      const editor = [mountedEditors.get(prompt.id), mountedEditors.get(prompt.note?.id ?? '')]
        .find((candidate) => candidate?.hasTextFocus())
      if (!(focusedElement instanceof HTMLInputElement) && !editor) return
      event.preventDefault()
      event.stopPropagation()
      if (isFinalMode) return
      const editorId = editor === mountedEditors.get(prompt.note?.id ?? '') ? prompt.note?.id : prompt.id
      const viewState = editor?.saveViewState()
      const titleSelection = focusedElement instanceof HTMLInputElement
        ? [focusedElement.selectionStart, focusedElement.selectionEnd] as const
        : null
      movePrompt(prompt, event.key === 'ArrowUp' ? -1 : 1)
      // Side effect: restore focus and selection after reordering or remounting in another category.
      await tick()
      if (editor && editorId) {
        const nextEditor = mountedEditors.get(editorId)
        if (viewState) nextEditor?.restoreViewState(viewState)
        nextEditor?.focus()
      } else {
        const input = window.document.getElementById(`base-card-${prompt.id}`)?.querySelector('input')
        input?.focus({ preventScroll: true })
        if (titleSelection) input?.setSelectionRange(...titleSelection)
      }
    }
    node.addEventListener('keydown', keydown, true)
    return { destroy: () => node.removeEventListener('keydown', keydown, true) }
  }

  // ---- Drag and drop shared by screen rails, tree rows, dividers, and sidebar status headers ----
  type MockDragSource = { kind: 'prompt' | 'category'; id: string; title: string; isNote?: boolean }
  type MockDragHandleOptions = MockDragSource & { disabled?: boolean }
  type MockDropEdge = 'top' | 'bottom'
  type MockEdgeMode = 'none' | 'top' | 'bottom' | 'top-and-bottom'
  /** Drop action, 'blocked' for a drop that would change nothing, or null when the target rejects the source. */
  type MockDropResult = (() => void) | 'blocked' | null
  type MockDropTarget = {
    key: string
    /** Row edges that choose a before/after placement for this source; whole-target drops omit it. */
    edges?: (source: MockDragSource) => MockEdgeMode
    resolve: (source: MockDragSource, edge: MockDropEdge | null) => MockDropResult
  }
  /** Placement in one status group: before or after an entry, or first in the category when neither is given. */
  type MockPromptPlacement = { group: MockGroup; categoryId: string; beforeId?: string; afterId?: string }
  let dragSource = $state<MockDragSource | null>(null)
  let dragPosition = $state({ x: 0, y: 0 })
  /** Hovered target and edge; blocked targets draw the gray no-op indicator. */
  let activeDrop = $state<{ key: string; edge: MockDropEdge | null; isBlocked: boolean } | null>(null)
  let activeDropAction: (() => void) | null = null
  const dropTargets = new SvelteMap<HTMLElement, MockDropTarget>()

  /** Status given to an entry entering a group; entries already active keep Todo or In Progress. */
  const getGroupEntryStatus = (group: MockGroup, prompt: MockPrompt): MockPromptStatus =>
    group === 'Active'
      ? matchesGroup(prompt, 'Active') ? prompt.status : MockPromptStatus.Todo
      : MockPromptStatus[group]

  const movePromptTo = (prompt: MockPrompt, placement: MockPromptPlacement) => {
    const status = getGroupEntryStatus(placement.group, prompt)
    removePrompt(prompt)
    prompt.categoryId = placement.categoryId
    const prompts = getCategoryPrompts(placement.categoryId)
    const anchorId = placement.beforeId ?? placement.afterId
    const anchorIndex = anchorId ? prompts.findIndex((item) => item.id === anchorId) : -1
    prompts.splice(anchorIndex < 0 ? 0 : anchorIndex + (placement.afterId ? 1 : 0), 0, prompt)
    if (status !== prompt.status) setPromptStatus(prompt, status)
  }

  /** Resolves an entry drop, blocking drops that leave the entry in its current place. */
  const resolvePromptMove = (source: MockDragSource, placement: MockPromptPlacement): MockDropResult => {
    if (source.kind !== 'prompt') return null
    const prompt = allPrompts.find((item) => item.id === source.id)
    if (!prompt) return null
    if (matchesGroup(prompt, placement.group)) {
      // Finalized groups order by finalization time, so a move within one changes nothing.
      if (isFinalGroup(placement.group)) return 'blocked'
      if (prompt.categoryId === placement.categoryId) {
        const visible = visiblePrompts(getCategoryPrompts(placement.categoryId), placement.group)
        const index = visible.findIndex((item) => item.id === prompt.id)
        const isNoOp = placement.beforeId !== undefined
          ? placement.beforeId === prompt.id || placement.beforeId === visible[index + 1]?.id
          : placement.afterId !== undefined
            ? placement.afterId === prompt.id || placement.afterId === visible[index - 1]?.id
            : index === 0
        if (isNoOp) return 'blocked'
      }
    }
    return () => movePromptTo(prompt, placement)
  }

  /** Resolves a category reorder before the next category, or to the end for null. */
  const resolveCategoryMove = (source: MockDragSource, nextCategoryId: string | null): MockDropResult => {
    if (source.kind !== 'category') return null
    const index = categories.findIndex((category) => category.id === source.id)
    if (index < 0) return null
    if (nextCategoryId === source.id || (categories[index + 1]?.id ?? null) === nextCategoryId) return 'blocked'
    return () => {
      const [category] = categories.splice(index, 1)
      const nextIndex = nextCategoryId ? categories.findIndex((item) => item.id === nextCategoryId) : -1
      categories.splice(nextIndex < 0 ? categories.length : nextIndex, 0, category)
    }
  }

  /** Screen divider: entries land after its previous entry; root boundary dividers also reorder categories. */
  const getDividerDropTarget = (
    category: MockCategory | undefined,
    afterId: string | undefined,
    nextCategoryId: string | null | undefined
  ): MockDropTarget => ({
    key: `divider:${category?.id ?? 'base-root'}:${afterId ?? 'initial'}`,
    resolve: (source) => source.kind === 'category'
      ? nextCategoryId === undefined ? null : resolveCategoryMove(source, nextCategoryId)
      : resolvePromptMove(source, { group: screenMode, categoryId: category?.id ?? 'base-root', afterId })
  })

  /** Sidebar status header: moves an entry into that group at the top of its category. */
  const getStatusHeaderDropTarget = (group: MockGroup): MockDropTarget => ({
    key: `status-header:${group}`,
    resolve: (source) => {
      const prompt = allPrompts.find((item) => item.id === source.id)
      if (source.kind !== 'prompt' || !prompt) return null
      return matchesGroup(prompt, group) ? 'blocked' : resolvePromptMove(source, { group, categoryId: prompt.categoryId })
    }
  })

  // Side effect: register a local drop target for this mockup's gesture, never the live drag/drop registry.
  const mockDropTarget = (node: HTMLElement, target: MockDropTarget) => {
    dropTargets.set(node, target)
    return {
      update(next: MockDropTarget) { dropTargets.set(node, next) },
      destroy() { dropTargets.delete(node) }
    }
  }

  /** Finds the accepting target under the pointer, ignoring rows scrolled outside their scroll area. */
  const findDropTarget = (source: MockDragSource, x: number, y: number) => {
    for (const [element, target] of dropTargets) {
      const rect = element.getBoundingClientRect()
      if (!rect.height || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue
      const clip = element.closest('[data-drop-clip]')?.getBoundingClientRect()
      if (clip && (y < clip.top || y > clip.bottom)) continue
      const mode = target.edges?.(source) ?? 'none'
      const edge: MockDropEdge | null = mode === 'none'
        ? null
        : mode === 'top-and-bottom' ? (y < rect.top + rect.height / 2 ? 'top' : 'bottom') : mode
      const result = target.resolve(source, edge)
      if (result !== null) return { key: target.key, edge, result }
    }
    return null
  }

  /** Scrolls the screen or a tree while a drag pauses near its top or bottom edge. */
  const autoScrollDuringDrag = (x: number, y: number) => {
    for (const scroller of document.querySelectorAll<HTMLElement>('[data-drop-clip]')) {
      const rect = scroller.getBoundingClientRect()
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue
      if (y < rect.top + 32) scroller.scrollTop -= 12
      else if (y > rect.bottom - 32) scroller.scrollTop += 12
    }
  }

  /** A drag released over its own row would also click it; swallow that click. */
  const suppressNextClick = () => {
    const swallow = (event: MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('click', swallow, { capture: true, once: true })
    window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
  }

  // Side effect: own the pointer gesture, local ghost, and drop indicators until drop or Escape.
  const mockDragHandle = (node: HTMLElement, options: MockDragHandleOptions) => {
    let source = options
    let cleanupGesture = () => {}
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || source.disabled) return
      event.preventDefault()
      const startX = event.clientX
      const startY = event.clientY
      const dragged: MockDragSource = { kind: source.kind, id: source.id, title: source.title, isNote: source.isNote }
      const move = (next: PointerEvent) => {
        if (!dragSource && Math.hypot(next.clientX - startX, next.clientY - startY) < 4) return
        if (!dragSource) dragSource = dragged
        dragPosition = { x: next.clientX + 4, y: next.clientY + 4 }
        const hit = findDropTarget(dragged, next.clientX, next.clientY)
        activeDropAction = typeof hit?.result === 'function' ? hit.result : null
        const isBlocked = hit?.result === 'blocked'
        if (activeDrop?.key !== hit?.key || activeDrop?.edge !== hit?.edge || activeDrop?.isBlocked !== isBlocked) {
          activeDrop = hit ? { key: hit.key, edge: hit.edge, isBlocked } : null
        }
        autoScrollDuringDrag(next.clientX, next.clientY)
      }
      const up = () => {
        const wasDragging = dragSource !== null
        const action = activeDropAction
        cleanupGesture()
        action?.()
        if (wasDragging) suppressNextClick()
      }
      const cancel = (next: KeyboardEvent) => { if (next.key === 'Escape') cleanupGesture() }
      cleanupGesture = () => {
        document.removeEventListener('pointermove', move)
        document.removeEventListener('pointerup', up)
        document.removeEventListener('pointercancel', cleanupGesture)
        document.removeEventListener('keydown', cancel)
        activeDrop = null
        activeDropAction = null
        dragSource = null
      }
      document.addEventListener('pointermove', move)
      document.addEventListener('pointerup', up)
      document.addEventListener('pointercancel', cleanupGesture)
      document.addEventListener('keydown', cancel)
    }
    node.addEventListener('pointerdown', down)
    return {
      update(next: MockDragHandleOptions) { source = next },
      destroy() { cleanupGesture(); node.removeEventListener('pointerdown', down) }
    }
  }

  /** Rail drag handles are cthulhu-ui IconButtons, whose button action takes an untyped parameter. */
  const railDragHandle: Action<HTMLButtonElement, unknown> = (node, options) => {
    const handle = mockDragHandle(node, options as MockDragHandleOptions)
    return {
      update: (next: unknown) => handle.update(next as MockDragHandleOptions),
      destroy: handle.destroy
    }
  }

  // ---- Tab Collection Sidebar ----
  /** Sidebar width follows the live app's 275px default and 240–400px resize range. */
  let sidebarWidth = $state(275)
  let isResizingSidebar = $state(false)
  let sidebarElement = $state<HTMLElement | null>(null)

  // Side effect: capture the sash pointer and clamp the sidebar width until release.
  const startSidebarResize = (event: PointerEvent) => {
    const sash = event.currentTarget as HTMLElement
    const startX = event.clientX
    const startWidth = sidebarWidth
    const resize = (moveEvent: PointerEvent) => {
      sidebarWidth = Math.min(400, Math.max(240, startWidth + moveEvent.clientX - startX))
    }
    const stop = () => {
      isResizingSidebar = false
      sash.removeEventListener('pointermove', resize)
      sash.removeEventListener('pointerup', stop)
      sash.removeEventListener('pointercancel', stop)
    }
    event.preventDefault()
    sash.setPointerCapture(event.pointerId)
    isResizingSidebar = true
    sash.addEventListener('pointermove', resize)
    sash.addEventListener('pointerup', stop)
    sash.addEventListener('pointercancel', stop)
  }

  /** Sidebar keeps finalized sections above the category-ordered workflows. */
  const sidebarGroups: MockGroup[] = ['Completed', 'Archived', 'Active', 'Backlog']
  const groupIcons: Record<MockGroup, LucideIcon> = {
    Active: ListTodo,
    Backlog: Clock,
    Completed: CircleCheckBig,
    Archived: Archive
  }
  /** Finalized sections appear only after their toolbar toggle or a header filter selects them. */
  let shownFinalGroups = $state<Record<MockFinalGroup, boolean>>({ Completed: false, Archived: false })
  const groupCounts = $derived(Object.fromEntries(groups.map((group) =>
    [group, allPrompts.filter((prompt) => matchesGroup(prompt, group)).length])) as Record<MockGroup, number>)
  const statusFilterItems = $derived(groups.map((group) => ({ id: group, label: group, count: groupCounts[group] })))

  /** Shows a finalized group at the top of the screen, or leaves it for the latest visible group when hidden. */
  const toggleFinalGroup = (group: MockFinalGroup) => {
    toggledAccordionHeights = null
    if (!shownFinalGroups[group]) {
      shownFinalGroups[group] = true
      scrollTopByMode[group] = 0
      void setScreenMode(group)
      return
    }
    shownFinalGroups[group] = false
    if (screenMode !== group) return
    const returnMode = modeHistory.find((mode) => mode !== group && (!isFinalGroup(mode) || shownFinalGroups[mode]))
    void setScreenMode(returnMode ?? 'Active')
  }

  // Sidebar status accordion: proportional section heights, header toggles, and sashes between expanded sections.
  const ACCORDION_COLLAPSED_HEIGHT_PX = 36
  /** The 36px header plus the live 64px minimum content height. */
  const ACCORDION_MINIMUM_EXPANDED_HEIGHT_PX = 100
  type MockAccordionSection = { group: MockGroup; expanded: boolean; weightPx: number }
  /** Expansion and configured height weight per section; Active starts at 400px and the others at 200px. */
  let accordionSections = $state<Record<MockGroup, { expanded: boolean; weightPx: number }>>({
    Active: { expanded: true, weightPx: 400 },
    Backlog: { expanded: true, weightPx: 200 },
    Completed: { expanded: true, weightPx: 200 },
    Archived: { expanded: true, weightPx: 200 }
  })
  const resolvedAccordionSections = $derived<MockAccordionSection[]>(sidebarGroups
    .filter((group) => !isFinalGroup(group) || shownFinalGroups[group])
    .map((group) => ({ group, ...accordionSections[group] })))
  let accordionElement = $state<HTMLDivElement | null>(null)
  let accordionHeightPx = $state(0)
  /** Heights captured by a header toggle so headers above it keep their positions. */
  let toggledAccordionHeights = $state<Record<string, number> | null>(null)
  let accordionDragGroup = $state<MockGroup | null>(null)
  let accordionDragHeights = $state<Record<string, number> | null>(null)

  /** Gives collapsed sections their header height and shares the rest by weight, honoring minimum heights. */
  const calculateAccordionHeights = (sections: MockAccordionSection[], availableHeightPx: number) => {
    const heights: Record<string, number> = {}
    let unallocated = sections.filter((section) => section.expanded)
    const collapsedHeightPx = (sections.length - unallocated.length) * ACCORDION_COLLAPSED_HEIGHT_PX
    let remainingHeightPx = Math.max(
      unallocated.length * ACCORDION_MINIMUM_EXPANDED_HEIGHT_PX,
      availableHeightPx - collapsedHeightPx
    )
    for (const section of sections) {
      if (!section.expanded) heights[section.group] = ACCORDION_COLLAPSED_HEIGHT_PX
    }
    while (unallocated.length > 0) {
      const scale = remainingHeightPx / unallocated.reduce((sum, section) => sum + section.weightPx, 0)
      const constrained = unallocated.filter((section) => section.weightPx * scale < ACCORDION_MINIMUM_EXPANDED_HEIGHT_PX)
      if (constrained.length === 0) {
        for (const section of unallocated) heights[section.group] = section.weightPx * scale
        break
      }
      for (const section of constrained) {
        heights[section.group] = ACCORDION_MINIMUM_EXPANDED_HEIGHT_PX
        remainingHeightPx -= ACCORDION_MINIMUM_EXPANDED_HEIGHT_PX
      }
      unallocated = unallocated.filter((section) => !constrained.includes(section))
    }
    return heights
  }
  const accordionHeights = $derived(
    accordionDragHeights ?? toggledAccordionHeights ?? calculateAccordionHeights(resolvedAccordionSections, accordionHeightPx)
  )

  /** Shrinks expanded sections in the given order without crossing their minimum and returns the absorbed height. */
  const shrinkAccordionSections = (
    sections: MockAccordionSection[],
    heights: Record<string, number>,
    indexes: number[],
    requestedHeightPx: number
  ) => {
    let remainingHeightPx = requestedHeightPx
    for (const index of indexes) {
      const section = sections[index]
      if (!section.expanded) continue
      const absorbedHeightPx = Math.max(0, Math.min(remainingHeightPx, heights[section.group] - ACCORDION_MINIMUM_EXPANDED_HEIGHT_PX))
      heights[section.group] -= absorbedHeightPx
      remainingHeightPx -= absorbedHeightPx
      if (remainingHeightPx === 0) break
    }
    return requestedHeightPx - remainingHeightPx
  }

  /** Collapses into the last expanded section, or expands by taking space from below first, then above. */
  const toggleAccordionSection = (group: MockGroup) => {
    const sections = resolvedAccordionSections
    const index = sections.findIndex((section) => section.group === group)
    const nextSections = sections.map((section) =>
      section.group === group ? { ...section, expanded: !section.expanded } : section)
    const heights = { ...accordionHeights }
    if (sections[index].expanded) {
      const releasedHeightPx = heights[group] - ACCORDION_COLLAPSED_HEIGHT_PX
      const receivingSection = nextSections.findLast((section) => section.expanded)
      heights[group] = ACCORDION_COLLAPSED_HEIGHT_PX
      if (receivingSection) heights[receivingSection.group] += releasedHeightPx
    } else {
      const targetHeightPx = calculateAccordionHeights(nextSections, accordionHeightPx)[group]
      const unusedHeightPx = Math.max(0, accordionHeightPx - Object.values(heights).reduce((sum, height) => sum + height, 0))
      let remainingHeightPx = Math.max(0, targetHeightPx - heights[group] - unusedHeightPx)
      const belowIndexes = nextSections.map((_, sectionIndex) => sectionIndex).filter((sectionIndex) => sectionIndex > index).reverse()
      remainingHeightPx -= shrinkAccordionSections(nextSections, heights, belowIndexes, remainingHeightPx)
      if (remainingHeightPx > 0) {
        const aboveIndexes = nextSections.map((_, sectionIndex) => sectionIndex).filter((sectionIndex) => sectionIndex < index).reverse()
        shrinkAccordionSections(nextSections, heights, aboveIndexes, remainingHeightPx)
      }
      heights[group] = targetHeightPx
    }
    accordionSections[group].expanded = !accordionSections[group].expanded
    toggledAccordionHeights = heights
  }

  /** An expanded section has a sash when an expanded section above it can trade height. */
  const canResizeAccordionSection = (group: MockGroup) => {
    const index = resolvedAccordionSections.findIndex((section) => section.group === group)
    return index > 0 && resolvedAccordionSections[index].expanded &&
      resolvedAccordionSections.slice(0, index).some((section) => section.expanded)
  }

  /** The first of a trailing run of collapsed sections stays at the bottom. */
  const isAccordionSectionBottomAnchored = (group: MockGroup) => {
    const index = resolvedAccordionSections.findIndex((section) => section.group === group)
    if (index <= 0 || resolvedAccordionSections[index].expanded) return false
    return resolvedAccordionSections[index - 1].expanded &&
      resolvedAccordionSections.slice(index + 1).every((section) => !section.expanded)
  }

  // Side effect: capture a section sash, trade height with the sections above or below, then keep the new weights.
  const startAccordionResize = (group: MockGroup, event: PointerEvent) => {
    if (event.button !== 0 || accordionDragGroup || !canResizeAccordionSection(group)) return
    event.preventDefault()
    event.stopPropagation()
    const sash = event.currentTarget as HTMLElement
    const sections = resolvedAccordionSections
    const index = sections.findIndex((section) => section.group === group)
    const startY = event.clientY
    const startHeights = { ...accordionHeights }
    let hasChanged = false
    accordionDragGroup = group
    accordionDragHeights = { ...startHeights }
    toggledAccordionHeights = null
    document.body.style.cursor = 'ns-resize'
    const resize = (moveEvent: PointerEvent) => {
      const deltaPx = moveEvent.clientY - startY
      const heights = { ...startHeights }
      let absorbedPx = 0
      if (deltaPx > 0) {
        const shrinkingIndexes = sections.map((_, sectionIndex) => sectionIndex).filter((sectionIndex) => sectionIndex >= index)
        absorbedPx = shrinkAccordionSections(sections, heights, shrinkingIndexes, deltaPx)
        heights[sections.slice(0, index).findLast((section) => section.expanded)!.group] += absorbedPx
      } else if (deltaPx < 0) {
        const shrinkingIndexes = sections.map((_, sectionIndex) => sectionIndex).filter((sectionIndex) => sectionIndex < index).reverse()
        absorbedPx = shrinkAccordionSections(sections, heights, shrinkingIndexes, -deltaPx)
        heights[group] += absorbedPx
      }
      if (absorbedPx > 0) hasChanged = true
      accordionDragHeights = heights
    }
    const stop = () => {
      if (hasChanged && accordionDragHeights) {
        for (const section of sections) {
          if (section.expanded) accordionSections[section.group].weightPx = accordionDragHeights[section.group]
        }
      }
      accordionDragGroup = null
      accordionDragHeights = null
      document.body.style.cursor = ''
      sash.removeEventListener('pointermove', resize)
      sash.removeEventListener('pointerup', stop)
      sash.removeEventListener('pointercancel', stop)
    }
    sash.setPointerCapture(event.pointerId)
    sash.addEventListener('pointermove', resize)
    sash.addEventListener('pointerup', stop)
    sash.addEventListener('pointercancel', stop)
  }

  // Side effect: measure the accordion's available height and drop toggle snapshots whenever it resizes.
  $effect(() => {
    if (!accordionElement) return
    const element = accordionElement
    const observer = new ResizeObserver(() => {
      accordionHeightPx = element.clientHeight
      toggledAccordionHeights = null
    })
    accordionHeightPx = element.clientHeight
    observer.observe(element)
    return () => observer.disconnect()
  })

  // Prompt tree rows per status group; category expansion is shared by every tree, like the live per-category key.
  type MockTreeRow =
    | { kind: 'prompt'; key: string; prompt: MockPrompt; indent: 0 | 1; isLastRow: boolean }
    | { kind: 'category'; key: string; category: MockCategory; isExpanded: boolean }
    | { kind: 'empty-category'; key: string; category: MockCategory }
  const treeCollapsedCategoryIds = new SvelteSet<string>()
  const getTreeRows = (group: MockGroup): MockTreeRow[] => {
    if (isFinalGroup(group)) {
      const prompts = allPrompts.filter((prompt) => matchesGroup(prompt, group))
        .sort((left, right) => (right.finalizedAt ?? 0) - (left.finalizedAt ?? 0))
      return prompts.map((prompt, index) =>
        ({ kind: 'prompt', key: `prompt:${prompt.id}`, prompt, indent: 0, isLastRow: index === prompts.length - 1 }))
    }
    const rows: MockTreeRow[] = []
    const uncategorized = visiblePrompts(rootPrompts, group)
    uncategorized.forEach((prompt, index) =>
      rows.push({ kind: 'prompt', key: `prompt:${prompt.id}`, prompt, indent: 0, isLastRow: index === uncategorized.length - 1 }))
    for (const category of categories) {
      const isExpanded = !treeCollapsedCategoryIds.has(category.id)
      rows.push({ kind: 'category', key: `category:${category.id}`, category, isExpanded })
      if (!isExpanded) continue
      const prompts = visiblePrompts(category.prompts, group)
      if (prompts.length === 0) rows.push({ kind: 'empty-category', key: `empty:${category.id}`, category })
      prompts.forEach((prompt, index) =>
        rows.push({ kind: 'prompt', key: `prompt:${prompt.id}`, prompt, indent: 1, isLastRow: index === prompts.length - 1 }))
    }
    return rows
  }
  const treeRowsByGroup = $derived(Object.fromEntries(groups.map((group) => [group, getTreeRows(group)])) as Record<MockGroup, MockTreeRow[]>)
  const areAllTreeCategoriesCollapsed = $derived(
    categories.length > 0 && categories.every((category) => treeCollapsedCategoryIds.has(category.id))
  )
  const toggleTreeCategory = (categoryId: string) => {
    if (treeCollapsedCategoryIds.has(categoryId)) treeCollapsedCategoryIds.delete(categoryId)
    else treeCollapsedCategoryIds.add(categoryId)
  }
  const toggleAllTreeCategories = () => {
    if (areAllTreeCategoriesCollapsed) treeCollapsedCategoryIds.clear()
    else for (const category of categories) treeCollapsedCategoryIds.add(category.id)
  }

  /** The header selection highlights the first row of the displayed group's tree. */
  const selectedTreeRowKey = $derived(selection.kind === 'header'
    ? (treeRowsByGroup[screenMode][0]?.key ?? null)
    : `${selection.kind}:${selection.id}`)
  /** Live row states: active rows keep their fill and other rows lose hover feedback during a drag. */
  const getTreeRowState = (group: MockGroup, key: string, source: MockDragSource) =>
    dragSource?.kind === source.kind && dragSource.id === source.id
      ? 'dragging'
      : group === screenMode && selectedTreeRowKey === key
        ? dragSource ? 'drag-active' : 'active'
        : dragSource ? 'drag-idle' : 'idle'

  /** Tree drop edges inset by one indent for drops into a category, matching the live 15px + 12px-per-level rule. */
  const getTreeIndicatorInsetPx = (indent: number) => 15 + indent * 12

  /** Tree entry row: entries land before or after it; the first tree row also accepts its top edge. */
  const getTreePromptDropTarget = (group: MockGroup, row: Extract<MockTreeRow, { kind: 'prompt' }>, isFirstRow: boolean): MockDropTarget => ({
    key: `tree:${group}:${row.key}`,
    edges: (source) => source.kind === 'prompt' ? (isFirstRow ? 'top-and-bottom' : 'bottom') : 'none',
    resolve: (source, edge) => resolvePromptMove(source, {
      group,
      categoryId: isFinalGroup(group) && source.kind === 'prompt'
        ? (allPrompts.find((item) => item.id === source.id)?.categoryId ?? 'base-root')
        : row.prompt.categoryId,
      ...(edge === 'top' ? { beforeId: row.prompt.id } : { afterId: row.prompt.id })
    })
  })

  /** Tree category row: entries drop into the category; categories drop before it. */
  const getTreeCategoryDropTarget = (group: MockGroup, category: MockCategory, isFirstRow: boolean): MockDropTarget => ({
    key: `tree:${group}:category:${category.id}`,
    edges: (source) => source.kind === 'category' ? 'top' : isFirstRow ? 'top-and-bottom' : 'bottom',
    resolve: (source, edge) => source.kind === 'category'
      ? resolveCategoryMove(source, category.id)
      : edge === 'top'
        ? resolvePromptMove(source, { group, categoryId: 'base-root' })
        : resolvePromptMove(source, { group, categoryId: category.id })
  })

  /** Tree bottom spacer: categories move to the end; finalized trees accept entries. */
  const getTreeBottomDropTarget = (group: MockGroup): MockDropTarget => ({
    key: `tree:${group}:bottom-spacer`,
    edges: () => 'top',
    resolve: (source) => isFinalGroup(group)
      ? getStatusHeaderDropTarget(group).resolve(source, null)
      : resolveCategoryMove(source, null)
  })

  /** Empty status tree: entries drop at the top of the collection, or into a finalized group. */
  const getTreeEmptyDropTarget = (group: MockGroup): MockDropTarget => ({
    key: `tree:${group}:empty`,
    edges: () => 'top',
    resolve: (source) => isFinalGroup(group)
      ? getStatusHeaderDropTarget(group).resolve(source, null)
      : resolvePromptMove(source, { group, categoryId: 'base-root' })
  })

  /** Plain boundary after a screen category card: accepts only category reorders. */
  const getCategorySeparatorDropTarget = (categoryId: string, nextCategoryId: string | null): MockDropTarget => ({
    key: `separator:${categoryId}`,
    resolve: (source) => resolveCategoryMove(source, nextCategoryId)
  })

  // Side effect: keep the selected row visible in its status tree, scrolling only as far as needed.
  $effect(() => {
    const key = selectedTreeRowKey
    const group = screenMode
    if (!key || !sidebarElement) return
    const sidebar = sidebarElement
    window.requestAnimationFrame(() => {
      const row = sidebar.querySelector<HTMLElement>(`[data-tree-group="${group}"] [data-tree-row-key="${key}"]`)
      const scroller = row?.closest<HTMLElement>('.base-tree-scroll')
      if (!row || !scroller) return
      const rowRect = row.getBoundingClientRect()
      const scrollerRect = scroller.getBoundingClientRect()
      if (rowRect.top < scrollerRect.top) scroller.scrollTop -= scrollerRect.top - rowRect.top
      else if (rowRect.bottom > scrollerRect.bottom) scroller.scrollTop += rowRect.bottom - scrollerRect.bottom
    })
  })

  // ---- Menus ----
  const collectionActionItems: DropdownPopupItem[] = [
    { id: 'manage', label: 'Manage Categories', icon: FolderCog },
    { id: 'rename', label: 'Rename Collection', icon: Pencil },
    { id: 'delete', label: 'Delete Collection', icon: Trash2, variant: 'danger' }
  ]
  const categoryMenuItems: DropdownPopupItem[] = [
    { id: 'open', label: 'Open Category', icon: ArrowRight },
    { id: 'settings', label: 'Open Category Settings', icon: Settings }
  ]
  const dividerMenuItems: DropdownPopupItem[] = [
    { id: 'content', label: 'Add Task', icon: FileText },
    { id: 'note', label: 'Add Note', icon: NotebookPen }
  ]
  const selectCollectionAction = (item: DropdownPopupItem) => {
    if (item.id === 'manage') openManageCategories()
    else if (item.id === 'rename') openRenameDialog()
    else requestCollectionDelete()
  }
  /** Right-clicking a menu-owning row opens its menu at the cursor, like the live tree rows and dividers. */
  const openContextMenu = (event: MouseEvent, openAt: (event: MouseEvent) => void, requireButton = false) => {
    event.preventDefault()
    if (event.button !== 2 || (requireButton && !(event.target as Element).closest('button'))) return
    openAt(event)
  }

  /** Empty collections delete immediately; others require typing the confirmation word. */
  const requestCollectionDelete = () => {
    const deleteContents = () => { rootPrompts = []; categories = [] }
    if (!rootPrompts.length && !categories.length) { deleteContents(); return }
    openConfirmation({
      title: 'Delete Collection',
      subtitle: rootTitle,
      description: 'This collection and everything inside it will be permanently deleted, including completed and archived tasks.',
      typedConfirmationAction: 'delete this collection',
      confirmText: 'Delete collection',
      onconfirm: deleteContents
    })
  }

  // ---- Rename Collection dialog ----
  let isRenameDialogOpen = $state(false)
  let renameValue = $state('')
  let hasRenameInteracted = $state(false)
  const renameValidationMessage = $derived(
    !renameValue.trim()
      ? 'Collection name is required'
      : otherCollectionNames.some((name) => name.toLocaleLowerCase() === renameValue.trim().toLocaleLowerCase())
        ? 'A collection with this name already exists'
        : null
  )
  const renameErrorMessage = $derived(hasRenameInteracted ? renameValidationMessage : null)
  const isRenameDisabled = $derived(Boolean(renameValidationMessage) || renameValue.trim() === rootTitle)
  const openRenameDialog = () => {
    renameValue = rootTitle
    hasRenameInteracted = false
    isRenameDialogOpen = true
  }
  const submitRename = () => {
    if (isRenameDisabled) return
    rootTitle = renameValue.trim()
    isRenameDialogOpen = false
  }

  // ---- Manage Categories dialog ----
  let isManageCategoriesOpen = $state(false)
  let managementDrafts = $state<MockCategoryDraft[]>([])
  /** Categories as they were when the dialog opened, for change detection. */
  let managementOriginals = $state<{ id: string; title: string; shortDescription: string; initialPromptText: string }[]>([])
  let selectedCategoryId = $state<string | null>(null)
  let managementNameInput = $state<HTMLInputElement | null>(null)
  const selectedCategoryDraft = $derived(
    managementDrafts.find((draft) => draft.id === selectedCategoryId) ?? null
  )
  const managementItems = $derived<ManagementSelectorPanelItem[]>(managementDrafts.map((draft) => {
    const count = categories.find((category) => category.id === draft.id)?.prompts.length ?? 0
    return { id: draft.id, icon: Folder, text: draft.title.trim() || 'New Category', detail: getCountLabel(count) }
  }))
  const isDuplicateCategoryName = (draft: MockCategoryDraft) => managementDrafts.some((candidate) =>
    candidate.id !== draft.id &&
    candidate.title.trim().toLocaleLowerCase() === draft.title.trim().toLocaleLowerCase())
  const selectedCategoryNameError = $derived(
    !selectedCategoryDraft || !selectedCategoryDraft.hasInteracted
      ? null
      : !selectedCategoryDraft.title.trim()
        ? 'Category name is required'
        : isDuplicateCategoryName(selectedCategoryDraft)
          ? 'A category with this name already exists'
          : null
  )
  const managementDraftsValid = $derived(
    managementDrafts.every((draft) => draft.title.trim().length > 0 && !isDuplicateCategoryName(draft))
  )
  /** Changes ignore blank new drafts, like the live dialog. */
  const managementHasChanges = $derived(
    JSON.stringify(
      managementDrafts
        .map((draft) => ({
          id: draft.id,
          title: draft.title.trim(),
          shortDescription: draft.shortDescription.trim(),
          initialPromptText: draft.text
        }))
        .filter((draft) => draft.title || draft.shortDescription || draft.initialPromptText)
    ) !== JSON.stringify(managementOriginals)
  )

  /** Opens category management to the requested category or the first one. */
  const openManageCategories = (categoryId?: string) => {
    managementOriginals = categories.map(({ id, title, shortDescription, initialPromptText }) =>
      ({ id, title, shortDescription, initialPromptText }))
    managementDrafts = categories.map((category) => ({
      documentKind: 'category-draft',
      id: category.id,
      title: category.title,
      shortDescription: category.shortDescription,
      text: category.initialPromptText,
      fixedHeightPx: 176,
      minLines: 1,
      hasInteracted: false
    }))
    selectedCategoryId = categoryId && managementDrafts.some((draft) => draft.id === categoryId)
      ? categoryId
      : (managementDrafts[0]?.id ?? null)
    isManageCategoriesOpen = true
  }

  const resetManageCategories = () => {
    isManageCategoriesOpen = false
    managementDrafts = []
    managementOriginals = []
    selectedCategoryId = null
  }

  /** Appends a new draft and focuses its required name once its editor renders. */
  const addCategoryDraft = async () => {
    const id = window.crypto.randomUUID()
    managementDrafts.push({
      documentKind: 'category-draft',
      id,
      title: '',
      shortDescription: '',
      text: '',
      fixedHeightPx: 176,
      minLines: 1,
      hasInteracted: false
    })
    selectedCategoryId = id
    // Side effect: wait for the new draft's fields before focusing its name.
    await tick()
    managementNameInput?.focus()
    managementNameInput?.select()
  }

  const deleteSelectedCategoryDraft = () => {
    if (!selectedCategoryDraft) return
    const index = managementDrafts.findIndex((draft) => draft.id === selectedCategoryDraft.id)
    managementDrafts.splice(index, 1)
    selectedCategoryId = managementDrafts[index]?.id ?? managementDrafts[index - 1]?.id ?? null
  }

  /** Saves every draft at once; entries of deleted categories become uncategorized. */
  const saveCategoryDrafts = () => {
    if (!managementDraftsValid || !managementHasChanges) return
    const retainedIds = new Set(managementDrafts.map((draft) => draft.id))
    for (const removedCategory of categories.filter((category) => !retainedIds.has(category.id))) {
      for (const prompt of removedCategory.prompts) prompt.categoryId = 'base-root'
      rootPrompts.push(...removedCategory.prompts)
    }
    categories = managementDrafts.map((draft) => {
      const existing = categories.find((category) => category.id === draft.id)
      return {
        id: draft.id,
        title: draft.title.trim(),
        shortDescription: draft.shortDescription.trim(),
        initialPromptText: draft.text,
        prompts: existing?.prompts ?? [],
        collapsed: existing?.collapsed ?? false
      }
    })
    resetManageCategories()
  }

  // ---- Template dialog and copy workflows ----
  type MockTemplateDialogMode = 'set-template' | 'copy-with-template'
  let isTemplateDialogOpen = $state(false)
  let templateDialogPrompt = $state<MockPrompt | null>(null)
  let templateDialogMode = $state<MockTemplateDialogMode>('set-template')
  /** Set Template stages one choice until confirmation; null stages No template. */
  let stagedTemplateId = $state<string | null>(null)
  /** Resolves the pending Copy with Template press once its dialog copies or closes. */
  let resolveTemplateCopy: ((didCopy: boolean) => void) | null = null
  const isNoTemplateActive = $derived(templateDialogMode === 'set-template' && stagedTemplateId === null)
  const templateSelectionControl = $derived(templateDialogMode === 'copy-with-template' ? 'copy' : 'radio')

  // ---- Workflow selector layouts ----
  type MockWorkflowLayout = 'columns' | 'list' | 'cards'
  /** Shortcut lists, or one workflow collection by ID. */
  type MockWorkflowScope = string
  type MockWorkflowEntry = {
    workflow: MockTemplate
    collection: MockTemplateCollection
    category: MockTemplateCategory | null
    usedLabel?: string
  }
  type MockWorkflowGroup = {
    id: string
    title: string
    entries: MockWorkflowEntry[]
  }

  const workflowEntries: MockWorkflowEntry[] = templateCollections.flatMap((collection) => [
    ...collection.templates.map((workflow) => ({ workflow, collection, category: null })),
    ...collection.categories.flatMap((category) =>
      category.templates.map((workflow) => ({ workflow, collection, category })))
  ])
  const getWorkflowEntry = (workflowId: string | null) =>
    workflowEntries.find((entry) => entry.workflow.id === workflowId) ?? null

  /** Recently copied workflows, newest first. */
  const recentWorkflowUses = [
    { id: 'implement-approved-change', label: 'Today' },
    { id: 'draft-implementation-plan', label: 'Yesterday' },
    { id: 'trace-root-cause', label: '2 days ago' },
    { id: 'review-completed-change', label: '4 days ago' },
    { id: 'write-playwright-scenario', label: 'Last week' }
  ]
  const favoriteWorkflowIds = new SvelteSet<string>([
    'implement-approved-change',
    'review-completed-change',
    'trace-root-cause',
    'write-playwright-scenario'
  ])

  let workflowLayout = $state<MockWorkflowLayout>('columns')
  let workflowSearch = $state('')
  let workflowScope = $state<MockWorkflowScope>('product-templates')
  let hoveredWorkflowKey = $state<string | null>(null)
  /** Copy with Workflow previews the last hovered option, since clicking one copies and closes. */
  let previewWorkflowId = $state<string | null>(null)
  type MockWorkflowPreviewMode = 'workflow' | 'combined'
  let workflowPreviewMode = $state<MockWorkflowPreviewMode>('workflow')
  const workflowPreviewModeItems: { id: MockWorkflowPreviewMode; label: string }[] = [
    { id: 'workflow', label: 'Workflow' },
    { id: 'combined', label: 'With Task' }
  ]
  /** The list layout collapses collections independently of the other layouts' scope. */
  const collapsedWorkflowCollectionIds = new SvelteSet<string>()

  const normalizedWorkflowSearch = $derived(workflowSearch.trim().toLowerCase())
  const isWorkflowSearchActive = $derived(normalizedWorkflowSearch.length > 0)
  const searchedWorkflowEntries = $derived(workflowEntries.filter((entry) =>
    !normalizedWorkflowSearch ||
    [entry.workflow.title, entry.collection.title, entry.category?.title ?? '', entry.workflow.text]
      .some((value) => value.toLowerCase().includes(normalizedWorkflowSearch))))
  const recentWorkflowEntries = $derived(recentWorkflowUses.flatMap((use) => {
    const entry = searchedWorkflowEntries.find((item) => item.workflow.id === use.id)
    return entry ? [{ ...entry, usedLabel: use.label }] : []
  }))
  const favoriteWorkflowEntries = $derived(
    searchedWorkflowEntries.filter((entry) => favoriteWorkflowIds.has(entry.workflow.id)))
  const getCollectionWorkflowEntries = (collectionId: string) =>
    searchedWorkflowEntries.filter((entry) => entry.collection.id === collectionId)
  const getScopeEntries = (scope: MockWorkflowScope) =>
    scope === 'recent' ? recentWorkflowEntries
      : scope === 'favorites' ? favoriteWorkflowEntries
        : scope === 'all' ? searchedWorkflowEntries
          : getCollectionWorkflowEntries(scope)

  /** Collections group All Workflows, categories group one collection, and shortcut lists stay flat. */
  const getScopeWorkflowGroups = (scope: MockWorkflowScope): MockWorkflowGroup[] => {
    if (scope === 'recent' || scope === 'favorites') return [{ id: scope, title: '', entries: getScopeEntries(scope) }]
    if (scope === 'all') {
      return templateCollections
        .map((collection) => ({ id: collection.id, title: collection.title, entries: getCollectionWorkflowEntries(collection.id) }))
        .filter((group) => group.entries.length > 0)
    }
    const entries = getCollectionWorkflowEntries(scope)
    const collection = templateCollections.find((item) => item.id === scope)
    return [
      { id: `${scope}:uncategorized`, title: '', entries: entries.filter((entry) => !entry.category) },
      ...(collection?.categories ?? []).map((category) => ({
        id: category.id,
        title: category.title,
        entries: entries.filter((entry) => entry.category?.id === category.id)
      }))
    ].filter((group) => group.entries.length > 0)
  }

  const getScopeTitle = (scope: MockWorkflowScope) =>
    scope === 'recent' ? 'Recent'
      : scope === 'favorites' ? 'Favorites'
        : scope === 'all' ? 'All Workflows'
          : (templateCollections.find((collection) => collection.id === scope)?.title ?? '')

  const getWorkflowCountLabel = (count: number) => `${count} ${count === 1 ? 'workflow' : 'workflows'}`

  /** First line of the workflow's own instructions, shown beneath its title. */
  const getWorkflowSummary = (text: string) =>
    text.split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .map((line) => line.replace(/^-\s*/, '').trim())
      .find((line) => line && !line.includes('[[PROMPT_TEXT]]')) ?? ''

  const getWorkflowPath = (entry: MockWorkflowEntry) =>
    entry.category ? `${entry.collection.title} › ${entry.category.title}` : entry.collection.title

  const isWorkflowStaged = (workflowId: string) =>
    templateDialogMode === 'set-template' && stagedTemplateId === workflowId
  const stagedWorkflowEntry = $derived(getWorkflowEntry(stagedTemplateId))
  /** Set Workflow previews the staged choice; Copy with Workflow previews the last hovered option. */
  const previewWorkflowEntry = $derived(
    templateDialogMode === 'copy-with-template' ? getWorkflowEntry(previewWorkflowId) : stagedWorkflowEntry)
  const previewTaskText = $derived(templateDialogPrompt?.text ?? '')

  /** Whether the task already uses this workflow, so its option shows the Current tag. */
  const isCurrentWorkflow = (workflowId: string) =>
    templateDialogPrompt?.templateState === 'selected' && templateDialogPrompt.templateId === workflowId

  /** Whether a collection holds the staged Set Workflow choice, so its rail entry or chip shows a dot. */
  const scopeHoldsStagedWorkflow = (scope: MockWorkflowScope) =>
    templateDialogMode === 'set-template' && stagedWorkflowEntry?.collection.id === scope

  const toggleWorkflowFavorite = (workflowId: string) => {
    if (favoriteWorkflowIds.has(workflowId)) favoriteWorkflowIds.delete(workflowId)
    else favoriteWorkflowIds.add(workflowId)
  }

  const toggleWorkflowCollection = (collectionId: string) => {
    if (collapsedWorkflowCollectionIds.has(collectionId)) collapsedWorkflowCollectionIds.delete(collectionId)
    else collapsedWorkflowCollectionIds.add(collectionId)
  }

  const setAllWorkflowCollectionsCollapsed = (collapsed: boolean) => {
    collapsedWorkflowCollectionIds.clear()
    if (collapsed) for (const collection of templateCollections) collapsedWorkflowCollectionIds.add(collection.id)
  }

  /** Tracks the hovered option for inline hover fills and the Copy with Workflow preview. */
  const hoverWorkflow = (key: string | null, workflowId?: string) => {
    hoveredWorkflowKey = key
    if (workflowId) previewWorkflowId = workflowId
  }

  const workflowDialogWidthClass = $derived(
    workflowLayout === 'list' ? 'max-w-[640px]' : workflowLayout === 'cards' ? 'max-w-[1000px]' : 'max-w-[1080px]')

  const getWorkflowOptionFill = (isActive: boolean, isHovered: boolean) =>
    isActive ? 'var(--ui-accent-action-hover-fill)' : isHovered ? 'var(--ui-neutral-normal-surface)' : 'transparent'

  const getWorkflowScopeFill = (isActive: boolean, isHovered: boolean) =>
    isActive ? 'var(--ui-neutral-selection-surface)' : isHovered ? 'var(--ui-neutral-normal-surface)' : 'transparent'

  const openTemplateDialog = (prompt: MockPrompt, mode: MockTemplateDialogMode) => {
    templateDialogPrompt = prompt
    templateDialogMode = mode
    stagedTemplateId = mode === 'set-template' && prompt.templateState === 'selected' ? prompt.templateId : null
    workflowSearch = ''
    hoveredWorkflowKey = null
    workflowPreviewMode = 'workflow'
    previewWorkflowId = prompt.templateState === 'selected' ? prompt.templateId : recentWorkflowUses[0].id
    workflowScope = getWorkflowEntry(prompt.templateId)?.collection.id ?? 'recent'
    collapsedWorkflowCollectionIds.clear()
    for (const collection of templateCollections.slice(2)) {
      if (collection.id !== workflowScope) collapsedWorkflowCollectionIds.add(collection.id)
    }
    isTemplateDialogOpen = true
  }

  // Side effect: open the workflow selector for the planning task once the mockup mounts.
  onMount(() => {
    const prompt = rootPrompts.find((item) => item.id === 'base-plan')
    if (prompt) openTemplateDialog(prompt, 'set-template')
  })

  const settleTemplateCopy = (didCopy: boolean) => {
    const resolve = resolveTemplateCopy
    resolveTemplateCopy = null
    resolve?.(didCopy)
  }

  const applyTemplate = (prompt: MockPrompt, templateId: string | null) => {
    prompt.templateId = templateId
    prompt.templateState = templateId ? 'selected' : 'no-template'
  }

  /** Copies from Backlog, Completed, and Archived move the task to In Progress, so they confirm first. */
  const confirmCopyMove = (prompt: MockPrompt) => {
    if (prompt.status !== MockPromptStatus.Backlog && !isFinalStatus(prompt.status)) return Promise.resolve(true)
    return new Promise<boolean>((resolve) => openConfirmation({
      title: 'Copy Task',
      description: `Copying this task will move it from ${getStatusLabel(prompt.status)} to In Progress.`,
      confirmText: 'Copy and Move',
      variant: 'informational',
      icon: Copy,
      closeOnOutsideClick: false,
      onconfirm: () => resolve(true),
      oncancel: () => resolve(false)
    }))
  }

  /** Copies the task's composed text; an undecided task records No template, and copying starts the task. */
  const copyPrompt = async (prompt: MockPrompt) => {
    if (!(await confirmCopyMove(prompt))) return false
    await window.navigator.clipboard.writeText(getCopyText(prompt))
    if (prompt.templateState === 'not-selected') applyTemplate(prompt, null)
    if (prompt.status !== MockPromptStatus.InProgress) setPromptStatus(prompt, MockPromptStatus.InProgress)
    return true
  }

  /** Copy with Template opens the picker and resolves whether a choice was copied. */
  const copyWithTemplate = (prompt: MockPrompt) => new Promise<boolean>((resolve) => {
    settleTemplateCopy(false)
    resolveTemplateCopy = resolve
    openTemplateDialog(prompt, 'copy-with-template')
  })

  /** Applies a choice, closes the picker, and copies the task with it. */
  const selectTemplateAndCopy = async (templateId: string | null) => {
    const prompt = templateDialogPrompt
    isTemplateDialogOpen = false
    if (!prompt) return
    applyTemplate(prompt, templateId)
    settleTemplateCopy(await copyPrompt(prompt))
  }

  const selectTemplateOption = (templateId: string | null) => {
    if (templateDialogMode === 'copy-with-template') void selectTemplateAndCopy(templateId)
    else stagedTemplateId = templateId
  }

  const confirmTemplateSelection = () => {
    if (templateDialogPrompt) applyTemplate(templateDialogPrompt, stagedTemplateId)
    isTemplateDialogOpen = false
  }

  // ---- Monaco editors ----
  const EDITOR_BODY_PADDING_TOP_PX = 8
  const EDITOR_BODY_PADDING_RIGHT_PX = 10
  const EDITOR_BODY_PADDING_BOTTOM_PX = 10
  const EDITOR_BODY_PADDING_LEFT_PX = 10
  const editorSizing = {
    fontSize: 16,
    minLines: 2,
    maxLines: 35,
    attachedNoteReservedLines: 10
  }
  const lineHeightPx = Math.round(editorSizing.fontSize * 1.35)
  const editorCleanupCallbacks = new SvelteSet<() => void>()

  const clampEditorHeight = (heightPx: number, document: MockDocument): number => {
    const prompt = allPrompts.find((item) => item.id === document.id)
    const reservedNoteLines = prompt?.note?.visible
      ? Math.ceil((noteHeights.get(prompt.note.id) ?? lineHeightPx) / lineHeightPx)
      : 0
    const maxLines = document.documentKind === 'attached-note'
      ? editorSizing.attachedNoteReservedLines
      : editorSizing.maxLines - reservedNoteLines
    const minLines = Math.min(document.minLines ?? editorSizing.minLines, maxLines)
    return Math.min(Math.max(heightPx, lineHeightPx * minLines), lineHeightPx * maxLines)
  }

  // Side effect: visible attached notes share their task's line budget; hiding one returns its space.
  $effect(() => {
    for (const prompt of allPrompts) {
      if (prompt.note) {
        void prompt.note.visible
        void noteHeights.get(prompt.note.id)
      }
      const syncHeight = editorHeightSync.get(prompt.id)
      if (syncHeight) untrack(syncHeight)
    }
  })

  const getTokenCount = (text: string): number => estimateTokenCount(text)

  const getEditorUri = (documentId: string) =>
    monaco.Uri.file(`/cthulhu-prompt/mockups/prompt-collection-base/${documentId}.md`)

  const markPromptEdited = (prompt: MockPrompt) => {
    prompt.isEdited = true
    prompt.modifiedLabel = 'Updated today'
  }

  const createEditor = (host: HTMLElement, document: MockDocument) => {
    const modelUri = getEditorUri(document.id)
    const existingModel = monaco.editor.getModel(modelUri)
    const model = existingModel ?? monaco.editor.createModel(document.text, 'markdown', modelUri)
    model.setValue(document.text)

    const editor = monaco.editor.create(host, {
      model,
      automaticLayout: true,
      pasteAs: { enabled: false },
      ariaLabel: document.documentKind === 'category-draft' ? 'Initial Prompt Text' : `${document.id} editor`,
      fontSize: editorSizing.fontSize,
      lineHeight: lineHeightPx,
      lineNumbers: 'on',
      lineNumbersMinChars: 3,
      glyphMargin: false,
      minimap: { enabled: false },
      renderLineHighlightOnlyWhenFocus: true,
      renderWhitespace: 'none',
      renderValidationDecorations: 'off',
      revealHorizontalRightPadding: 0,
      scrollBeyondLastLine: false,
      overviewRulerBorder: false,
      scrollbar: { handleMouseWheel: false, alwaysConsumeMouseWheel: false },
      cursorSmoothCaretAnimation: 'off',
      smoothScrolling: false,
      wordWrap: 'on',
      wordWrapColumn: 80,
      dimension: {
        width: Math.max(1, host.clientWidth),
        height: document.fixedHeightPx ??
          clampEditorHeight(
            lineHeightPx * Math.max(1, document.text.split('\n').length),
            document
          )
      }
    })
    mountedEditors.set(document.id, editor)
    editorFindDecorations.set(document.id, editor.createDecorationsCollection())

    const syncHeight = () => {
      const heightPx = document.fixedHeightPx ??
        clampEditorHeight(Math.ceil(editor.getContentHeight()), document)
      if (document.documentKind === 'attached-note' && noteHeights.get(document.id) !== heightPx) {
        noteHeights.set(document.id, heightPx)
      }
      host.style.height = `${heightPx}px`
      editor.layout({ width: Math.max(1, host.clientWidth), height: heightPx })
    }

    editorHeightSync.set(document.id, syncHeight)
    syncHeight()
    const viewState = editorViewStates.get(document.id)
    if (viewState) editor.restoreViewState(viewState)
    const contentSizeDisposable = editor.onDidContentSizeChange(syncHeight)
    const contentDisposable = editor.onDidChangeModelContent(() => {
      document.text = editor.getValue()
      if (document.documentKind === 'attached-note') {
        const note = document as MockAttachedNote
        note.isEdited = true
        note.modifiedLabel = 'Updated today'
      } else if (document.documentKind === 'entry') markPromptEdited(document as MockPrompt)
    })

    /** Entry whose body or attached note this editor shows; category drafts have none. */
    const getOwnerPrompt = () => document.documentKind === 'attached-note'
      ? allPrompts.find((prompt) => prompt.note?.id === document.id)
      : allPrompts.find((prompt) => prompt.id === document.id)
    const getTitleInput = (prompt: MockPrompt) =>
      window.document.getElementById(`base-card-${prompt.id}`)?.querySelector<HTMLInputElement>('input') ?? null

    // Plain ArrowUp at the body's start moves to the title's end, ArrowDown at its end moves to the note's start,
    // and ArrowUp at the note's start returns to the body's end; selections and open suggestions keep Monaco's keys.
    const keyDownDisposable = editor.onKeyDown((event) => {
      if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
      const isUp = event.keyCode === monaco.KeyCode.UpArrow
      if (!isUp && event.keyCode !== monaco.KeyCode.DownArrow) return
      const owner = getOwnerPrompt()
      if (!owner || editor.getDomNode()?.querySelector('.suggest-widget.visible')) return
      const isAttachedNote = document.documentKind === 'attached-note'
      if (isAttachedNote && !isUp) return
      const leave = isAttachedNote
        ? () => focusEditorAtEdge(mountedEditors.get(owner.id), 'end')
        : isUp
          ? () => {
              const input = getTitleInput(owner)
              input?.setSelectionRange(input.value.length, input.value.length)
              input?.focus({ preventScroll: true })
            }
          : owner.note?.visible ? () => focusEditorAtEdge(mountedEditors.get(owner.note!.id), 'start') : null
      if (!leave) return
      const selections = editor.getSelections()
      if (selections?.length !== 1 || !selections[0].isEmpty()) return
      const edge = isUp ? new monaco.Position(1, 1) : editor.getModel()!.getFullModelRange().getEndPosition()
      if (!selections[0].getPosition().equals(edge)) return
      event.preventDefault()
      event.stopPropagation()
      leave()
    })

    // An entry's title, body, and note share wheel scrolling while any of them has focus; fixed-height editors always
    // scroll. A gesture that starts while the editor can scroll stays with it at its edge instead of moving the screen.
    let lastWheelTimeStampMs = Number.NEGATIVE_INFINITY
    let isWheelGestureLatchedToEditor = false
    const handleWheelCapture = (event: WheelEvent) => {
      const owner = getOwnerPrompt()
      const isFocused = owner
        ? window.document.activeElement === getTitleInput(owner) ||
          mountedEditors.get(owner.id)?.hasWidgetFocus() === true ||
          mountedEditors.get(owner.note?.id ?? '')?.hasWidgetFocus() === true
        : editor.hasWidgetFocus()
      const handleMouseWheel = document.fixedHeightPx !== undefined || isFocused
      if (editor.getOption(monaco.editor.EditorOption.scrollbar).handleMouseWheel !== handleMouseWheel) {
        editor.updateOptions({ scrollbar: { handleMouseWheel } })
      }
      if (!isFocused || event.deltaY === 0) return
      const scrollTop = editor.getScrollTop()
      const canEditorScroll = event.deltaY > 0
        ? scrollTop + editor.getLayoutInfo().height < editor.getScrollHeight()
        : scrollTop > 0
      if (event.timeStamp - lastWheelTimeStampMs > 250) isWheelGestureLatchedToEditor = canEditorScroll
      lastWheelTimeStampMs = event.timeStamp
      if (!isWheelGestureLatchedToEditor || canEditorScroll) return
      event.preventDefault()
      event.stopPropagation()
    }
    host.addEventListener('wheel', handleWheelCapture, { capture: true, passive: false })

    let isDisposed = false
    const cleanup = () => {
      if (isDisposed) return
      isDisposed = true
      contentSizeDisposable.dispose()
      contentDisposable.dispose()
      keyDownDisposable.dispose()
      host.removeEventListener('wheel', handleWheelCapture, { capture: true })
      const viewState = editor.saveViewState()
      if (viewState) editorViewStates.set(document.id, viewState)
      editorHeightSync.delete(document.id)
      editorFindDecorations.get(document.id)?.clear()
      editorFindDecorations.delete(document.id)
      editor.dispose()
      mountedEditors.delete(document.id)
      if (!existingModel) model.dispose()
    }

    editorCleanupCallbacks.add(cleanup)

    return () => {
      cleanup()
      editorCleanupCallbacks.delete(cleanup)
    }
  }

  /** Focuses an editor with one collapsed cursor at the document edge facing the field being left. */
  const focusEditorAtEdge = (
    editor: monaco.editor.IStandaloneCodeEditor | undefined,
    edge: 'start' | 'end'
  ) => {
    if (!editor) return
    const position = edge === 'start'
      ? new monaco.Position(1, 1)
      : editor.getModel()!.getFullModelRange().getEndPosition()
    editor.setPosition(position, 'keyboard')
    editor.revealPosition(position)
    editor.focus()
  }

  const mountMockupMonaco = (node: HTMLElement, document: MockDocument) => {
    // Side effect: mount a real Monaco instance for this mock document and dispose it with the host.
    const destroy = createEditor(node, document)
    return { destroy }
  }

  // Side effect: clicking the editor's padding focuses that section without adding a tab stop.
  const focusEditorFromPadding = (node: HTMLElement, document: MockDocument) => {
    const click = (event: MouseEvent) => {
      if (!(event.target as HTMLElement).closest('.monaco-editor')) mountedEditors.get(document.id)?.focus()
    }
    node.addEventListener('click', click)
    return { destroy: () => node.removeEventListener('click', click) }
  }

  // Side effect: dispose any Monaco instance still owned by the mockup when it unmounts, and settle a pending copy.
  onDestroy(() => {
    for (const cleanup of editorCleanupCallbacks) cleanup()
    editorCleanupCallbacks.clear()
    settleTemplateCopy(false)
  })

  /** Whether a modal dialog owns the keyboard; menus and dialogs consume Escape through the shared keyboard router. */
  const isAnyDialogOpen = $derived(isTemplateDialogOpen || isRenameDialogOpen || isManageCategoriesOpen || isConfirmationOpen)

  // Side effect: handle collection find shortcuts and Escape for the find widget; remove the listener on unmount.
  $effect(() => {
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && findOpen && !isAnyDialogOpen) findOpen = false
      if (event.ctrlKey && event.key.toLowerCase() === 'f' && !isAnyDialogOpen) {
        event.preventDefault()
        findOpen = true
        findInput?.focus()
        findInput?.select()
      }
      if (event.key === 'F3' && findOpen && !isAnyDialogOpen) {
        event.preventDefault()
        revealFindMatch(event.shiftKey ? -1 : 1)
      }
    }
    document.addEventListener('keydown', handleKeydown)

    return () => document.removeEventListener('keydown', handleKeydown)
  })

  const finalizedLabel = (prompt: MockPrompt) => {
    const days = Math.floor((Date.now() - (prompt.finalizedAt ?? Date.now())) / DAY_MS)
    return `${prompt.status} ${days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}`
  }

  const setPromptStatus = (prompt: MockPrompt, status: MockPromptStatus) => {
    prompt.status = status
    prompt.finalizedAt = isFinalStatus(status) ? Date.now() : null
  }

  /** The split delete button's alternate action: delete when archiving is the default, otherwise archive. */
  const getDeleteMoreOptions = (prompt: MockPrompt, isArchiveDefault: boolean): DropdownPopupMoreOptionsItem[] => {
    const itemLabel = prompt.isNote ? 'Note' : 'Task'
    return [isArchiveDefault
      ? { id: 'delete', label: `Delete ${itemLabel}`, detail: `Permanently delete ${itemLabel.toLowerCase()}`, icon: Trash2 }
      : { id: 'archive', label: `Archive ${itemLabel}`, detail: 'Move to Archived', icon: Archive }]
  }
</script>

<!-- Live MoveHereIndicator: blue bars around a Move Here label, or one gray bar when the drop changes nothing. -->
{#snippet MoveHereIndicator(isBlocked: boolean)}
  <div class="base-move-here" data-blocked={isBlocked ? 'true' : 'false'} aria-hidden="true">
    <span class="base-move-here-bar"></span>
    {#if !isBlocked}
      <span class="base-move-here-label text-sm"><span>Move Here</span></span>
      <span class="base-move-here-bar"></span>
    {/if}
  </div>
{/snippet}

<!-- Live DropIndicator: a chevron and line on a tree row's top or bottom edge. -->
{#snippet TreeDropIndicator(edge: 'top' | 'bottom', insetPx: number, isBlocked: boolean)}
  <div class="base-tree-drop-indicator" data-edge={edge} data-blocked={isBlocked ? 'true' : 'false'}
    style={`--base-drop-inset:${insetPx}px;`} aria-hidden="true">
    <svg width="100%" height="10">
      <path d="M3 1.5 L8 5 L3 8.5" />
      <line x1="8" y1="5" x2="100%" y2="5"></line>
    </svg>
  </div>
{/snippet}

<!-- Tree guide lines: one 1px line per indent level, 8px in and 12px apart, shown while the tree is hovered or focused. -->
{#snippet TreeGutter(indent: number, isLastRow: boolean)}
  <IndentGuideGutter
    class="base-tree-gutter"
    lineCount={indent}
    firstLineOffsetPx={8}
    lineStepPx={12}
    lineWidthPx={1}
    lineTopInsetPx={-1}
    lineBottomInsetPx={isLastRow ? 0 : -1}
  />
{/snippet}

{#snippet MonacoBody(document: MockDocument, testId: string)}
  <div
    id={`base-document-${document.id}`}
    class="base-monaco-shell"
    style={`padding:${EDITOR_BODY_PADDING_TOP_PX}px ${EDITOR_BODY_PADDING_RIGHT_PX}px ${EDITOR_BODY_PADDING_BOTTOM_PX}px ${EDITOR_BODY_PADDING_LEFT_PX}px;`}
    use:focusEditorFromPadding={document}
  >
    <div class="base-monaco-host" data-testid={testId} use:mountMockupMonaco={document}></div>
  </div>
{/snippet}

<!-- Attached note: the header row toggles the note and offers Separate Note while the task is not finalized. -->
{#snippet AttachedNoteSection(prompt: MockPrompt, note: MockAttachedNote)}
  <Separator />
  <div class="base-attached-note-header" data-hidden={note.visible ? 'false' : 'true'}>
    <button type="button" class="base-attached-note-toggle" data-testid={`base-mockup-attached-note-header-${prompt.id}`}
      aria-expanded={note.visible} aria-label={note.visible ? 'Collapse attached note' : 'Expand attached note'}
      onclick={() => { note.visible = !note.visible }}>
      {#if note.visible}
        <span class="base-status-indicator base-attached-note-indicator" data-edited={note.isEdited ? 'true' : 'false'}
          aria-hidden="true"></span>
      {/if}
      <RotatingChevron expanded={note.visible} size={18} iconSize={18} class="base-attached-note-chevron" />
      <span class="base-attached-note-copy">
        <span class="base-attached-note-title text-sm leading-5">Attached Note</span>
        <span class="base-attached-note-metadata text-xs">{note.visible ? note.modifiedLabel : 'Hidden'}</span>
      </span>
    </button>
    {#if note.visible && !isFinalStatus(prompt.status)}
      <IconButton icon={Scissors} label="Separate Note" title="Separate Note" size="compact-large-icon"
        testId={`base-mockup-separate-note-${prompt.id}`} onclick={() => separateNote(prompt)} />
    {/if}
  </div>
  {#if note.visible}
    <Separator />
    {@render MonacoBody(note, `base-mockup-note-${note.id}`)}
  {/if}
{/snippet}

<!-- Add Task divider: click adds a task here; the chevron or a right-click offers Add Task and Add Note. -->
{#snippet Divider(category?: MockCategory, afterId?: string, nextCategoryId?: string | null)}
  {#if !isFinalMode}
    {@const dropTarget = getDividerDropTarget(category, afterId, nextCategoryId)}
    <!-- An empty status group keeps every Add Task action revealed. -->
    <div class="base-divider-row" data-revealed={groupCounts[screenMode] === 0 ? 'true' : 'false'}
      data-testid={`base-mockup-divider-${category?.id ?? 'base-root'}-${afterId ?? 'initial'}`}
      use:mockDropTarget={dropTarget}>
      {#if activeDrop?.key === dropTarget.key}
        {@render MoveHereIndicator(activeDrop.isBlocked)}
      {:else}
        <DropdownPopupSimple label="Add options" items={dividerMenuItems}
          onselect={(item) => { void addPromptFromDivider(category, afterId, item.id === 'note') }}>
          {#snippet trigger(dropdown)}
            {@const addFromDivider = () => {
              if (dropdown.open) dropdown.toggle()
              void addPromptFromDivider(category, afterId)
            }}
            <!-- The whole content anchors the menu; only its buttons open it, matching left-click. -->
            <div use:dropdown.triggerAction role="group" class="base-divider-content"
              data-menu-open={dropdown.open ? 'true' : 'false'}
              oncontextmenu={(event) => openContextMenu(event, dropdown.openAt, true)}>
              <button type="button" class="base-divider-line-button" tabindex="-1" aria-label="Add Task from left separator"
                title="Add Task (right-click for more options)" onclick={addFromDivider}>
                <Separator />
              </button>
              <div class="base-divider-actions">
                <button type="button" class="base-divider-action-button text-xs leading-4" aria-label="Add Task"
                  title="Add Task (right-click for more options)" onclick={addFromDivider}>
                  <Plus size={13} aria-hidden="true" />
                  <span>Add Task</span>
                </button>
                <button type="button" class="base-divider-menu-button" tabindex="-1" aria-label="Add Task options"
                  aria-haspopup={dropdown.ariaHaspopup} aria-expanded={dropdown.ariaExpanded} title="More options"
                  data-testid="base-mockup-divider-menu-button" onclick={dropdown.toggle}>
                  <ChevronDown size={13} aria-hidden="true" />
                </button>
              </div>
              <button type="button" class="base-divider-line-button" tabindex="-1" aria-label="Add Task from right separator"
                title="Add Task (right-click for more options)" onclick={addFromDivider}>
                <Separator />
              </button>
            </div>
          {/snippet}
        </DropdownPopupSimple>
      {/if}
    </div>
  {:else}
    <div class="base-final-gap"><Separator /></div>
  {/if}
{/snippet}

<!-- Task or standalone note card: drag rail, title row with its toolbar, body editor, and the attached note. -->
{#snippet PromptCard(prompt: MockPrompt)}
  {@const itemLabel = prompt.isNote ? 'Note' : 'Task'}
  {@const contentLabel = itemLabel.toLowerCase()}
  {@const displayTitle = getDisplayTitle(prompt)}
  {@const isArchiveDefault = prompt.status !== 'Archived' && Boolean(prompt.title.trim() || prompt.text.trim())}
  {@const deletePrimaryLabel = isArchiveDefault ? `Archive ${contentLabel}` : `Delete ${contentLabel}`}
  {@const isCopyWithoutTemplate = prompt.templateState === 'not-selected'}
  {@const statusItem = getStatusItem(prompt.status)}
  {@const titleMatches = getTitleMatches(prompt)}
  {@const isHighlighted = navigationHighlight?.promptId === prompt.id}
  <!-- Focus inside a card selects it in the sidebar tree, like the live prompt-interaction selection. -->
  <article
    id={`base-card-${prompt.id}`}
    class="base-editor-card"
    data-testid={`base-mockup-prompt-editor-${prompt.id}`}
    data-follow-row="prompt"
    data-follow-id={prompt.id}
    data-dragging={dragSource?.kind === 'prompt' && dragSource.id === prompt.id ? 'true' : 'false'}
    use:promptMoveShortcuts={prompt}
    onfocusin={() => {
      selection = { kind: 'prompt', id: prompt.id }
      isSelectionManual = true
    }}
  >
    <div class="base-editor-rail base-prompt-rail">
      <!-- Keyed by generation so each tree click replays the rail's violet wash. -->
      {#key isHighlighted ? navigationHighlight?.generation : null}
        <span class="base-rail-highlight" data-navigation-highlight={isHighlighted ? 'true' : undefined} aria-hidden="true"></span>
      {/key}
      <IconButton
        icon={GripVertical}
        label={`Drag ${contentLabel}`}
        size="sidebar-rail"
        baseVariant="dim"
        class="base-rail-drag-button"
        disabled={isFinalMode}
        buttonAction={isFinalMode ? undefined : railDragHandle}
        buttonActionParameter={isFinalMode ? undefined : { kind: 'prompt', id: prompt.id, title: displayTitle, isNote: prompt.isNote }}
        grabCursor={!isFinalMode}
        tabindex={-1}
        onmousedown={(event) => event.preventDefault()}
      />
    </div>

    <div class="base-editor-body">
      <header class="base-prompt-title-area">
        <span class="base-status-indicator" data-status={prompt.status} data-edited={prompt.isEdited ? 'true' : 'false'}
          aria-hidden="true"></span>
        <div class="base-prompt-title-main">
          <IconCell icon={prompt.isNote ? Notebook : FileText} variant="title" />
          <div class="base-title-copy">
            <div class="base-title-field">
              <div class="base-title-highlights text-sm leading-5" class:italic={prompt.isNote} aria-hidden="true">
                <div class="base-title-mirror">
                  {#each titleMatches as match, matchIndex (match.offset)}
                    {prompt.title.slice(matchIndex === 0 ? 0 : titleMatches[matchIndex - 1].offset + findQuery.length, match.offset)}<span
                      class="base-title-match" data-current={match === activeFindMatch}
                    >{prompt.title.slice(match.offset, match.offset + findQuery.length)}</span>
                  {/each}{prompt.title.slice(titleMatches.length ? titleMatches[titleMatches.length - 1].offset + findQuery.length : 0)}
                </div>
              </div>
              <input class="base-title-input text-sm leading-5" class:italic={prompt.isNote} aria-label={`${itemLabel} title`}
                placeholder={prompt.title.trim() ? 'Title...' : `${prompt.fallbackTitle}...`} bind:value={prompt.title}
                oninput={() => markPromptEdited(prompt)}
                onscroll={(event) => syncTitleHighlightScroll(event.currentTarget)}
                onkeydown={(event) => {
                  // Plain Enter keeps the body's selection; plain ArrowDown starts at the body's first position.
                  if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    mountedEditors.get(prompt.id)?.focus()
                  } else if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    focusEditorAtEdge(mountedEditors.get(prompt.id), 'start')
                  }
                }} />
            </div>
            <div class="base-metadata-row text-xs">
              {#if prompt.isNote}
                <span class="base-metadata-note italic">Note</span>
                <SeparatorDot />
                {#if prompt.finalizedAt}
                  <span title={new Date(prompt.finalizedAt).toLocaleString()}>{finalizedLabel(prompt)}</span>
                {:else}
                  <span>{prompt.modifiedLabel}</span>
                {/if}
              {:else}
                <span class="base-template-label" data-template-state={prompt.templateState} title={getTemplateLabel(prompt)}>
                  <Layers class="h-3 w-3 shrink-0" aria-hidden="true" />
                  {getTemplateLabel(prompt)}
                </span>
                <SeparatorDot />
                <span>{prompt.modifiedLabel}</span>
                <SeparatorDot />
                <span>{getTokenCount(prompt.text)} {getTokenCount(prompt.text) === 1 ? 'token' : 'tokens'}</span>
                {#if prompt.finalizedAt}
                  <SeparatorDot />
                  <span title={new Date(prompt.finalizedAt).toLocaleString()}>{finalizedLabel(prompt)}</span>
                {/if}
              {/if}
            </div>
          </div>
        </div>

        <div class="base-prompt-actions">
          <div class="base-prompt-button-bar">
            {#if !prompt.isNote}
              <IconButtonBar>
                <CopyButton
                  copy={() => copyPrompt(prompt)}
                  icon={isCopyWithoutTemplate ? CopyMinus : Copy}
                  label={isCopyWithoutTemplate ? 'Copy without Workflow' : 'Copy Task'}
                  title={isCopyWithoutTemplate ? 'Copy without Workflow' : 'Copy Task'}
                  hoverVariant="accent"
                  testId={`base-mockup-copy-${prompt.id}`}
                />
                <!-- Shows the same copied state as Copy once its dialog finishes copying. -->
                <CopyButton
                  copy={() => copyWithTemplate(prompt)}
                  icon={CopyLayersIcon}
                  label="Copy with Workflow"
                  title="Copy with Workflow"
                  testId={`base-mockup-copy-with-template-${prompt.id}`}
                />
                <IconButton icon={Layers} label="Set Workflow" title="Set Workflow"
                  testId={`base-mockup-set-template-${prompt.id}`} onclick={() => openTemplateDialog(prompt, 'set-template')} />
              </IconButtonBar>
              <Separator orientation="vertical" class="base-actions-separator" />
            {/if}
            <IconButtonBar>
              {#if !prompt.isNote}
                <IconButton
                  icon={prompt.note ? NotebookXIcon : NotebookPen}
                  label={prompt.note ? 'Delete attached note' : 'Add attached note'}
                  title={prompt.note ? 'Delete attached note' : 'Add attached note'}
                  hoverVariant={prompt.note ? 'danger' : 'neutral'}
                  testId={`base-mockup-attached-note-button-${prompt.id}`}
                  onclick={() => { if (prompt.note) requestNoteDelete(prompt); else void addAttachedNote(prompt) }}
                />
              {/if}
              <IconButton icon={Maximize2} label="Open in editor" title="Open in editor" />
            </IconButtonBar>
          </div>

          <Separator orientation="vertical" class="base-actions-separator" />
          <div class="base-status-control">
            <SimpleSelectorButtonWithIntegratedButton
              label="Change status"
              items={getStatusMenuItems(prompt.status)}
              selectedItem={statusItem}
              showIcon
              testId={`base-mockup-status-${prompt.id}`}
              showIntegratedButton={statusItem.backwardAction !== undefined}
              showTrailingIntegratedButton={statusItem.forwardAction !== undefined}
              onselect={(item) => setPromptStatus(prompt, item.id as MockPromptStatus)}
            >
              {#snippet integratedButton()}
                {#if statusItem.backwardAction}
                  {@const action = statusItem.backwardAction}
                  <IconButton icon={action.icon} label={action.label} title={action.label} hoverVariant={action.hoverVariant}
                    onclick={() => setPromptStatus(prompt, action.status)} />
                {/if}
              {/snippet}
              {#snippet trailingIntegratedButton()}
                {#if statusItem.forwardAction}
                  {@const action = statusItem.forwardAction}
                  <IconButton icon={action.icon} label={action.label} title={action.label} hoverVariant={action.hoverVariant}
                    onclick={() => setPromptStatus(prompt, action.status)} />
                {/if}
              {/snippet}
            </SimpleSelectorButtonWithIntegratedButton>
          </div>

          <Separator orientation="vertical" class="base-actions-separator" />
          <IconButtonBar>
            {#if prompt.status !== 'Archived'}
              <SplitIconButton
                icon={isArchiveDefault ? Archive : Trash2}
                label={deletePrimaryLabel}
                title={deletePrimaryLabel}
                moreOptions={getDeleteMoreOptions(prompt, isArchiveDefault)}
                mainHoverVariant={isArchiveDefault ? 'neutral' : 'danger'}
                moreOptionsHoverVariant="neutral"
                testId={`base-mockup-delete-${prompt.id}`}
                onclick={() => isArchiveDefault ? setPromptStatus(prompt, MockPromptStatus.Archived) : requestPromptDelete(prompt)}
                onselect={(item) => item.id === 'archive' ? setPromptStatus(prompt, MockPromptStatus.Archived) : requestPromptDelete(prompt)}
              />
            {:else}
              <IconButton icon={Trash2} label={`Delete ${contentLabel}`} title={`Delete ${contentLabel}`} hoverVariant="danger"
                onclick={() => requestPromptDelete(prompt)} />
            {/if}
          </IconButtonBar>
        </div>
      </header>

      <Separator />
      {@render MonacoBody(prompt, `base-mockup-monaco-${prompt.id}`)}
      {#if prompt.note}
        {#key prompt.note.id}
          {@render AttachedNoteSection(prompt, prompt.note)}
        {/key}
      {/if}
    </div>
  </article>
{/snippet}

{#snippet CategoryCard(category: MockCategory)}
  {@const count = visiblePrompts(category.prompts).length}
  {@const toggleLabel = category.collapsed ? 'Expand category tasks' : 'Collapse category tasks'}
  <section id={`base-category-${category.id}`} class="base-category-section" data-category-id={category.id} data-testid={`base-mockup-category-${category.id}`}>
    <article id={`base-category-card-${category.id}`} class="base-editor-card base-category-card"
      data-follow-row="category" data-follow-id={category.id}>
      <div class="base-editor-rail base-category-rail">
        <IconButton
          icon={GripVertical}
          label="Drag category"
          size="sidebar-rail"
          baseVariant="dim"
          class="base-rail-drag-button"
          buttonAction={railDragHandle}
          buttonActionParameter={{ kind: 'category', id: category.id, title: category.title }}
          grabCursor
          tabindex={-1}
          onmousedown={(event) => event.preventDefault()}
        />
      </div>

      <div class="base-editor-body">
        <header class="base-category-title-bar">
          <div class="base-category-title-main">
            <IconButton icon={ChevronRight} label={toggleLabel} title={toggleLabel} ariaExpanded={!category.collapsed}
              iconSize={24} borderless class="base-category-chevron-toggle" iconClass="base-category-chevron"
              onclick={() => { category.collapsed = !category.collapsed }} />
            <IconCell icon={Folder} variant="title" />
            <div class="grid min-w-0 gap-1">
              <div class="base-category-title-line">
                <span class="base-category-title min-w-0 truncate text-base leading-5" title={category.title}>{category.title}</span>
                <IconButton icon={Pencil} label="Rename category" title="Rename category" size="tiny" baseVariant="muted"
                  hoverVariant="glyph" onclick={() => openManageCategories(category.id)} />
              </div>
              <div class="base-metadata-row text-xs">
                <span>{getCountLabel(count)}</span>
              </div>
            </div>
          </div>

          <IconButtonBar>
            <IconButton icon={FolderCog} label="Manage category" title="Manage category" hoverVariant="accent"
              onclick={() => openManageCategories(category.id)} />
          </IconButtonBar>
        </header>
      </div>
    </article>

    {#if !category.collapsed}
      <div class="base-category-children">
        {@render Divider(category)}
        {#each visiblePrompts(category.prompts) as prompt (prompt.id)}
          {@render PromptCard(prompt)}
          {@render Divider(category, prompt.id)}
        {/each}
      </div>
    {:else}
      {@const summaryTarget = {
        key: `collapsed:${category.id}`,
        resolve: (source: MockDragSource) => resolvePromptMove(source, { group: screenMode, categoryId: category.id })
      }}
      <div class="base-category-children base-collapsed-summary" use:mockDropTarget={summaryTarget}>
        {#if activeDrop?.key === summaryTarget.key}
          {@render MoveHereIndicator(activeDrop.isBlocked)}
        {:else}
          <button type="button" class="text-sm leading-5" onclick={() => { category.collapsed = false }}>
            {getCountLabel(count)} hidden. Click to expand...
          </button>
        {/if}
      </div>
    {/if}
    <div class="base-category-bottom-cap" aria-hidden="true"></div>
  </section>
{/snippet}

<!-- Compact inline text action used by empty categories and empty status trees. -->
{#snippet TreeInlineActionRow(text: string, indent: number, onclick: () => void)}
  <div class="base-tree-inline-row" style={`--base-tree-indent:${indent};`}>
    {#if indent > 0}{@render TreeGutter(indent, true)}{/if}
    <div class="base-tree-inline-button-wrap">
      <InlineTextButton {text} class="base-tree-inline-button" {onclick} />
    </div>
  </div>
{/snippet}

{#snippet TreePromptRow(group: MockGroup, row: Extract<MockTreeRow, { kind: 'prompt' }>, isFirstRow: boolean)}
  {@const dropTarget = getTreePromptDropTarget(group, row, isFirstRow)}
  {@const source = { kind: 'prompt' as const, id: row.prompt.id, title: getDisplayTitle(row.prompt), isNote: row.prompt.isNote }}
  <div class="base-tree-prompt-row" data-tree-row-key={row.key} style={`--base-tree-indent:${row.indent};`}
    use:mockDropTarget={dropTarget}>
    <!-- The status accent overlays the row without changing its geometry. -->
    <span class="base-status-indicator base-tree-status-indicator" data-status={row.prompt.status}
      data-edited={row.prompt.isEdited ? 'true' : 'false'} aria-hidden="true"></span>
    <button type="button" class="base-tree-prompt-button" data-row-state={getTreeRowState(group, row.key, source)}
      data-testid={`base-mockup-tree-${group}-${row.prompt.id}`}
      aria-current={group === screenMode && selectedTreeRowKey === row.key ? 'true' : undefined}
      use:mockDragHandle={source}
      onclick={(event) => {
        void navigateToPrompt(group, row.prompt)
        if (event.detail !== 0) event.currentTarget.blur()
      }}>
      {@render TreeGutter(row.indent, row.isLastRow)}
      <span class="base-tree-prompt-content">
        <span class="base-tree-prompt-label min-w-0 truncate text-sm" class:italic={row.prompt.isNote}>{source.title}</span>
      </span>
    </button>
    {#if activeDrop?.key === dropTarget.key && activeDrop.edge}
      {@render TreeDropIndicator(activeDrop.edge, getTreeIndicatorInsetPx(row.indent), activeDrop.isBlocked)}
    {/if}
  </div>
{/snippet}

<!-- Category rows toggle tree expansion; right-click opens the category options and hover reveals Add to top. -->
{#snippet TreeCategoryRow(group: MockGroup, row: Extract<MockTreeRow, { kind: 'category' }>, isFirstRow: boolean)}
  {@const dropTarget = getTreeCategoryDropTarget(group, row.category, isFirstRow)}
  {@const source = { kind: 'category' as const, id: row.category.id, title: row.category.title }}
  <div class="base-tree-category-row" data-tree-row-key={row.key} use:mockDropTarget={dropTarget}>
    <DropdownPopupSimple label={`Category options for ${row.category.title}`} items={categoryMenuItems}
      onselect={(item) => { if (item.id === 'open') void openCategory(group, row.category); else openManageCategories(row.category.id) }}>
      {#snippet trigger(dropdown)}
        <div use:dropdown.triggerAction role="group" class="base-tree-row" data-row-state={getTreeRowState(group, row.key, source)}
          data-testid={`base-mockup-tree-${group}-category-${row.category.id}`}
          oncontextmenu={(event) => openContextMenu(event, dropdown.openAt)}>
          <button type="button" class="base-tree-toggle-button"
            aria-label={`${row.isExpanded ? 'Collapse' : 'Expand'} category ${row.category.title}`}
            aria-expanded={row.isExpanded}
            use:mockDragHandle={source}
            onclick={(event) => {
              toggleTreeCategory(row.category.id)
              if (event.detail !== 0) event.currentTarget.blur()
            }}>
            <RotatingChevron expanded={row.isExpanded} size={24} iconSize={20} class="base-tree-chevron" />
            <IconCell icon={Folder} iconClass="base-tree-category-icon" variant="small" />
            <span class="base-tree-category-label min-w-0 truncate text-sm leading-5">{row.category.title}</span>
          </button>
          <div class="base-tree-action-slot">
            <div class="base-tree-category-actions">
              <IconButton icon={Plus} label={`Add Task to top of category ${row.category.title}`} size="compact" borderless
                class="base-tree-action-button"
                onclick={(event) => {
                  void addPromptFromTree(group, row.category)
                  if (event.detail !== 0) (event.currentTarget as HTMLElement).blur()
                }} />
            </div>
          </div>
        </div>
      {/snippet}
    </DropdownPopupSimple>
    {#if activeDrop?.key === dropTarget.key && activeDrop.edge}
      {@render TreeDropIndicator(activeDrop.edge, getTreeIndicatorInsetPx(activeDrop.edge === 'bottom' ? 1 : 0), activeDrop.isBlocked)}
    {/if}
  </div>
{/snippet}

<!-- One status group's prompt tree: uncategorized entries, then categories with their entries. -->
{#snippet StatusTree(group: MockGroup)}
  {@const rows = treeRowsByGroup[group]}
  <div class="base-sidebar-tree" data-tree-group={group}>
    {#if rows.length === 0}
      {@const emptyTarget = getTreeEmptyDropTarget(group)}
      <div class="base-tree-empty" use:mockDropTarget={emptyTarget}>
        {@render TreeInlineActionRow(
          `No ${group.toLowerCase()} tasks. Click to ${isFinalGroup(group) ? 'view' : 'add'}.`,
          0,
          () => { void (isFinalGroup(group) ? setScreenMode(group) : addPromptFromTree(group)) }
        )}
        {#if activeDrop?.key === emptyTarget.key && activeDrop.edge}
          {@render TreeDropIndicator(activeDrop.edge, getTreeIndicatorInsetPx(0), activeDrop.isBlocked)}
        {/if}
      </div>
    {:else}
      {@const bottomTarget = getTreeBottomDropTarget(group)}
      <div class="base-tree-scroll" data-drop-clip>
        {#each rows as row, rowIndex (row.key)}
          {#if row.kind === 'prompt'}
            {@render TreePromptRow(group, row, rowIndex === 0)}
          {:else if row.kind === 'category'}
            {@render TreeCategoryRow(group, row, rowIndex === 0)}
          {:else}
            {@render TreeInlineActionRow('Category is empty. Click to add.', 1, () => { void addPromptFromTree(group, row.category) })}
          {/if}
        {/each}
        <!-- One trailing row of space that also accepts end-of-tree drops. -->
        <div class="base-tree-bottom-spacer" use:mockDropTarget={bottomTarget}>
          {#if activeDrop?.key === bottomTarget.key && activeDrop.edge}
            {@render TreeDropIndicator(activeDrop.edge, getTreeIndicatorInsetPx(0), activeDrop.isBlocked)}
          {/if}
        </div>
      </div>
    {/if}
  </div>
{/snippet}

<!-- Workflow selector toolbar: search, the list layout's collapse controls, and the layout switcher. -->
{#snippet WorkflowSelectorToolbar()}
  <div style="display:flex; align-items:center; gap:8px; min-width:0;">
    <TextInput icon={Search} bind:value={workflowSearch} placeholder="Search workflows" aria-label="Search workflows"
      class="min-w-0 flex-1" />
    {#if workflowLayout === 'list'}
      <IconButtonBar style="gap:2px;">
        <IconButton icon={ChevronsDownUp} label="Collapse all collections" title="Collapse all collections"
          disabled={isWorkflowSearchActive} onclick={() => setAllWorkflowCollectionsCollapsed(true)} />
        <IconButton icon={ChevronsUpDown} label="Expand all collections" title="Expand all collections"
          disabled={isWorkflowSearchActive} onclick={() => setAllWorkflowCollectionsCollapsed(false)} />
      </IconButtonBar>
    {/if}
    <div role="group" aria-label="Layout"
      style="display:flex; flex:0 0 auto; align-items:center; gap:2px; box-sizing:border-box; height:40px; padding:1px; border:1px solid var(--ui-neutral-normal-border); border-radius:var(--cthulhu-ui-radius-control);">
      <IconButton icon={Columns3} label="Columns" title="Columns" active={workflowLayout === 'columns'}
        ariaPressed={workflowLayout === 'columns'} onclick={() => (workflowLayout = 'columns')} />
      <IconButton icon={LayoutList} label="List" title="List" active={workflowLayout === 'list'}
        ariaPressed={workflowLayout === 'list'} onclick={() => (workflowLayout = 'list')} />
      <IconButton icon={LayoutGrid} label="Cards" title="Cards" active={workflowLayout === 'cards'}
        ariaPressed={workflowLayout === 'cards'} onclick={() => (workflowLayout = 'cards')} />
    </div>
  </div>
{/snippet}

<!-- Explicit no-workflow choice, pinned above every layout's workflow options. -->
{#snippet NoWorkflowOption(key: string)}
  {@const isHovered = hoveredWorkflowKey === key}
  <button
    type="button"
    aria-pressed={templateDialogMode === 'set-template' ? isNoTemplateActive : undefined}
    data-testid="base-mockup-template-option-none"
    onclick={() => selectTemplateOption(null)}
    ondblclick={templateDialogMode === 'set-template' ? () => { void selectTemplateAndCopy(null) } : undefined}
    onpointerenter={() => hoverWorkflow(key)}
    onpointerleave={() => hoverWorkflow(null)}
    style={`display:flex; flex:0 0 auto; align-items:center; gap:10px; box-sizing:border-box; width:100%; min-width:0; height:44px; padding:0 12px 0 10px; border:1px solid ${isNoTemplateActive ? 'var(--ui-accent-muted-border)' : 'var(--ui-neutral-normal-border)'}; border-radius:var(--cthulhu-ui-radius-control); background:${getWorkflowOptionFill(isNoTemplateActive, isHovered)}; color:var(--ui-normal-text); text-align:left; cursor:${templateDialogMode === 'copy-with-template' ? 'pointer' : 'default'}; transition:background-color var(--ui-animation-duration-fast) ease-out;`}
  >
    <SelectionIndicator control={templateSelectionControl} checked={isNoTemplateActive} />
    <Ban size={16} style={`flex:0 0 auto; color:${isNoTemplateActive || isHovered ? 'var(--ui-hoverable-icon-glyph)' : 'var(--ui-secondary-icon-glyph)'};`} aria-hidden="true" />
    <span class="truncate text-sm font-semibold" style="flex:0 0 auto;">{NO_TEMPLATE_LABEL}</span>
    <span class="truncate text-xs" style="flex:1 1 auto; min-width:0; color:var(--ui-muted-text);">Use the task exactly as written</span>
    {#if templateDialogPrompt?.templateState === 'no-template'}
      {@render CurrentWorkflowTag()}
    {/if}
  </button>
{/snippet}

<!-- Marks the workflow the task uses today, so it stays findable after the staged choice changes. -->
{#snippet CurrentWorkflowTag()}
  <span class="text-xs leading-4.5 font-semibold"
    style="flex:0 0 auto; padding:0 7px; border:1px solid var(--ui-neutral-normal-border); border-radius:999px; color:var(--ui-secondary-text);">
    Current
  </span>
{/snippet}

<!-- Star toggle beside a workflow option; it stays visible while the workflow is a favorite. -->
{#snippet WorkflowFavoriteButton(workflowId: string, key: string)}
  {@const isFavorite = favoriteWorkflowIds.has(workflowId)}
  {@const isRevealed = isFavorite || hoveredWorkflowKey === key}
  <button
    type="button"
    aria-label={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
    title={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
    aria-pressed={isFavorite}
    onclick={() => toggleWorkflowFavorite(workflowId)}
    onpointerenter={() => hoverWorkflow(key)}
    onpointerleave={() => hoverWorkflow(null)}
    style={`display:flex; align-items:center; justify-content:center; width:26px; height:26px; padding:0; border:0; border-radius:var(--cthulhu-ui-radius-control); background:transparent; color:${isFavorite ? 'var(--ui-favorite-icon-glyph)' : 'var(--ui-hoverable-icon-glyph)'}; opacity:${isRevealed ? 1 : 0}; cursor:pointer; transition:opacity var(--ui-animation-duration-fast) ease-out;`}
  >
    <Star size={15} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
  </button>
{/snippet}

<!-- Accent dot beside a collection or shortcut that holds the staged workflow. -->
{#snippet StagedWorkflowDot()}
  <span aria-hidden="true"
    style="flex:0 0 auto; width:6px; height:6px; border-radius:50%; background:var(--ui-accent-link-text);"></span>
{/snippet}

<!-- Two-line workflow option: title over its summary, or over its collection path outside one collection. -->
{#snippet WorkflowOptionRow(entry: MockWorkflowEntry, keyPrefix: string, showPath: boolean)}
  {@const key = `${keyPrefix}:${entry.workflow.id}`}
  {@const isActive = isWorkflowStaged(entry.workflow.id)}
  {@const isHovered = hoveredWorkflowKey === key}
  {@const isPreviewed = templateDialogMode === 'copy-with-template' && previewWorkflowId === entry.workflow.id}
  <div style="position:relative; flex:0 0 auto; min-width:0;">
    <button
      type="button"
      aria-pressed={templateDialogMode === 'set-template' ? isActive : undefined}
      data-testid={`base-mockup-template-option-${entry.workflow.id}`}
      onclick={() => selectTemplateOption(entry.workflow.id)}
      ondblclick={templateDialogMode === 'set-template' ? () => { void selectTemplateAndCopy(entry.workflow.id) } : undefined}
      onpointerenter={() => hoverWorkflow(key, entry.workflow.id)}
      onpointerleave={() => hoverWorkflow(null)}
      style={`display:flex; align-items:center; gap:10px; box-sizing:border-box; width:100%; min-width:0; height:50px; padding:0 40px 0 10px; border:1px solid ${isActive ? 'var(--ui-accent-muted-border)' : isPreviewed ? 'var(--ui-neutral-normal-border)' : 'transparent'}; border-radius:var(--cthulhu-ui-radius-control); background:${getWorkflowOptionFill(isActive, isHovered)}; text-align:left; cursor:${templateDialogMode === 'copy-with-template' ? 'pointer' : 'default'}; transition:background-color var(--ui-animation-duration-fast) ease-out;`}
    >
      <SelectionIndicator control={templateSelectionControl} checked={isActive} />
      <span style="display:flex; flex:1 1 auto; flex-direction:column; gap:1px; min-width:0;">
        <span class="truncate text-sm font-semibold"
          style={`color:${isActive || isHovered ? 'var(--ui-normal-text)' : 'var(--ui-hoverable-text)'};`}>{entry.workflow.title}</span>
        <span class="truncate text-xs" style="color:var(--ui-muted-text);">
          {showPath ? getWorkflowPath(entry) : getWorkflowSummary(entry.workflow.text)}
        </span>
      </span>
      {#if isCurrentWorkflow(entry.workflow.id)}
        {@render CurrentWorkflowTag()}
      {/if}
      {#if entry.usedLabel}
        <span class="text-xs" style="flex:0 0 auto; color:var(--ui-muted-text);">{entry.usedLabel}</span>
      {/if}
    </button>
    <div style="position:absolute; top:12px; right:8px;">
      {@render WorkflowFavoriteButton(entry.workflow.id, key)}
    </div>
  </div>
{/snippet}

<!-- One-line workflow option for the list layout, with a muted trailing label. -->
{#snippet WorkflowCompactRow(entry: MockWorkflowEntry, keyPrefix: string, trailing: string)}
  {@const key = `${keyPrefix}:${entry.workflow.id}`}
  {@const isActive = isWorkflowStaged(entry.workflow.id)}
  {@const isHovered = hoveredWorkflowKey === key}
  <div style="position:relative; min-width:0;">
    <button
      type="button"
      aria-pressed={templateDialogMode === 'set-template' ? isActive : undefined}
      data-testid={`base-mockup-template-option-${keyPrefix}-${entry.workflow.id}`}
      onclick={() => selectTemplateOption(entry.workflow.id)}
      ondblclick={templateDialogMode === 'set-template' ? () => { void selectTemplateAndCopy(entry.workflow.id) } : undefined}
      onpointerenter={() => hoverWorkflow(key, entry.workflow.id)}
      onpointerleave={() => hoverWorkflow(null)}
      style={`display:flex; align-items:center; gap:9px; box-sizing:border-box; width:100%; min-width:0; height:32px; padding:0 38px 0 9px; border:1px solid ${isActive ? 'var(--ui-accent-muted-border)' : 'transparent'}; border-radius:var(--cthulhu-ui-radius-control); background:${getWorkflowOptionFill(isActive, isHovered)}; text-align:left; cursor:${templateDialogMode === 'copy-with-template' ? 'pointer' : 'default'}; transition:background-color var(--ui-animation-duration-fast) ease-out;`}
    >
      <SelectionIndicator control={templateSelectionControl} checked={isActive} />
      <span class="truncate text-sm"
        style={`flex:1 1 auto; min-width:0; color:${isActive || isHovered ? 'var(--ui-normal-text)' : 'var(--ui-hoverable-text)'};`}>{entry.workflow.title}</span>
      {#if isCurrentWorkflow(entry.workflow.id)}
        {@render CurrentWorkflowTag()}
      {/if}
      {#if trailing}
        <span class="truncate text-xs" style="flex:0 1 auto; max-width:45%; color:var(--ui-muted-text);">{trailing}</span>
      {/if}
    </button>
    <div style="position:absolute; top:3px; right:6px;">
      {@render WorkflowFavoriteButton(entry.workflow.id, key)}
    </div>
  </div>
{/snippet}

<!-- Workflow card for the cards layout: title, summary, location, and size. -->
{#snippet WorkflowCard(entry: MockWorkflowEntry, keyPrefix: string, showPath: boolean)}
  {@const key = `${keyPrefix}:${entry.workflow.id}`}
  {@const isActive = isWorkflowStaged(entry.workflow.id)}
  {@const isHovered = hoveredWorkflowKey === key}
  {@const tokenCount = getTokenCount(entry.workflow.text.replaceAll('[[PROMPT_TEXT]]', ''))}
  <div style="position:relative; min-width:0;">
    <button
      type="button"
      aria-pressed={templateDialogMode === 'set-template' ? isActive : undefined}
      data-testid={`base-mockup-template-card-${entry.workflow.id}`}
      onclick={() => selectTemplateOption(entry.workflow.id)}
      ondblclick={templateDialogMode === 'set-template' ? () => { void selectTemplateAndCopy(entry.workflow.id) } : undefined}
      onpointerenter={() => hoverWorkflow(key, entry.workflow.id)}
      onpointerleave={() => hoverWorkflow(null)}
      style={`display:flex; flex-direction:column; gap:7px; box-sizing:border-box; width:100%; height:136px; padding:12px 12px 10px; border:1px solid ${isActive ? 'var(--ui-accent-normal-border)' : isHovered ? 'var(--ui-neutral-focus-border)' : 'var(--ui-card-normal-border)'}; border-radius:var(--cthulhu-ui-radius-card); background:${isActive ? 'var(--ui-accent-action-fill)' : 'var(--ui-card-normal-surface)'}; text-align:left; cursor:${templateDialogMode === 'copy-with-template' ? 'pointer' : 'default'}; transition:background-color var(--ui-animation-duration-fast) ease-out, border-color var(--ui-animation-duration-fast) ease-out;`}
    >
      <span style="display:flex; align-items:flex-start; gap:9px; width:100%; min-width:0; padding-right:24px; box-sizing:border-box;">
        <span style="display:flex; flex:0 0 auto; align-items:center; height:20px;">
          <SelectionIndicator control={templateSelectionControl} checked={isActive} />
        </span>
        <span class="text-sm leading-5 font-semibold"
          style="flex:1 1 auto; min-width:0; overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; color:var(--ui-normal-text);">{entry.workflow.title}</span>
      </span>
      <span class="text-xs leading-4.5"
        style="overflow:hidden; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; color:var(--ui-secondary-text);">{getWorkflowSummary(entry.workflow.text)}</span>
      <span class="text-xs" style="display:flex; align-items:center; gap:6px; width:100%; min-width:0; margin-top:auto; color:var(--ui-muted-text);">
        <Folder size={12} style="flex:0 0 auto; color:var(--ui-muted-icon-glyph);" aria-hidden="true" />
        <span class="truncate" style="flex:1 1 auto; min-width:0;">
          {showPath ? getWorkflowPath(entry) : (entry.category?.title ?? entry.collection.title)}
        </span>
        {#if isCurrentWorkflow(entry.workflow.id)}
          {@render CurrentWorkflowTag()}
        {:else}
          <span style="flex:0 0 auto;">{tokenCount} {tokenCount === 1 ? 'token' : 'tokens'}</span>
        {/if}
      </span>
    </button>
    <div style="position:absolute; top:8px; right:8px;">
      {@render WorkflowFavoriteButton(entry.workflow.id, key)}
    </div>
  </div>
{/snippet}

<!-- No-workflow card leading the cards layout's grid. -->
{#snippet NoWorkflowCard()}
  {@const key = 'cards:none'}
  {@const isHovered = hoveredWorkflowKey === key}
  <button
    type="button"
    aria-pressed={templateDialogMode === 'set-template' ? isNoTemplateActive : undefined}
    data-testid="base-mockup-template-card-none"
    onclick={() => selectTemplateOption(null)}
    ondblclick={templateDialogMode === 'set-template' ? () => { void selectTemplateAndCopy(null) } : undefined}
    onpointerenter={() => hoverWorkflow(key)}
    onpointerleave={() => hoverWorkflow(null)}
    style={`display:flex; flex-direction:column; gap:7px; box-sizing:border-box; width:100%; height:136px; padding:12px 12px 10px; border:1px dashed ${isNoTemplateActive ? 'var(--ui-accent-normal-border)' : isHovered ? 'var(--ui-neutral-focus-border)' : 'var(--ui-neutral-hover-border)'}; border-radius:var(--cthulhu-ui-radius-card); background:${isNoTemplateActive ? 'var(--ui-accent-action-fill)' : isHovered ? 'var(--ui-neutral-subtle-action-hover-fill)' : 'transparent'}; text-align:left; cursor:${templateDialogMode === 'copy-with-template' ? 'pointer' : 'default'};`}
  >
    <span style="display:flex; align-items:center; gap:9px; width:100%; min-width:0;">
      <SelectionIndicator control={templateSelectionControl} checked={isNoTemplateActive} />
      <span class="text-sm leading-5 font-semibold" style="color:var(--ui-normal-text);">{NO_TEMPLATE_LABEL}</span>
    </span>
    <span class="text-xs leading-4.5" style="color:var(--ui-secondary-text);">Use the task exactly as written</span>
    <span class="text-xs" style="display:flex; align-items:center; gap:6px; width:100%; margin-top:auto; color:var(--ui-muted-text);">
      <span style="flex:1 1 auto;">{getTokenCount(previewTaskText)} {getTokenCount(previewTaskText) === 1 ? 'token' : 'tokens'}</span>
      {#if templateDialogPrompt?.templateState === 'no-template'}
        {@render CurrentWorkflowTag()}
      {/if}
    </span>
  </button>
{/snippet}

<!-- Message shown when a search or shortcut list has no workflows. -->
{#snippet WorkflowEmptyState(scope: MockWorkflowScope)}
  <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; padding:44px 16px; text-align:center;">
    {#if isWorkflowSearchActive}
      <SearchX size={22} style="color:var(--ui-muted-icon-glyph);" aria-hidden="true" />
      <span class="text-sm font-semibold" style="color:var(--ui-secondary-text);">No matching workflows</span>
      <span class="text-xs" style="color:var(--ui-muted-text);">Try another search, or search All Workflows.</span>
    {:else if scope === 'favorites'}
      <Star size={22} style="color:var(--ui-muted-icon-glyph);" aria-hidden="true" />
      <span class="text-sm font-semibold" style="color:var(--ui-secondary-text);">No favorites yet</span>
      <span class="text-xs" style="color:var(--ui-muted-text);">Star a workflow to keep it here.</span>
    {:else}
      <Layers size={22} style="color:var(--ui-muted-icon-glyph);" aria-hidden="true" />
      <span class="text-sm font-semibold" style="color:var(--ui-secondary-text);">No workflows</span>
    {/if}
  </div>
{/snippet}

<!-- Columns layout rail entry: a shortcut list or one workflow collection, with its matching count. -->
{#snippet WorkflowScopeRow(scope: MockWorkflowScope, Icon: LucideIcon, label: string, count: number, iconColor: string)}
  {@const key = `scope:${scope}`}
  {@const isActive = workflowScope === scope}
  {@const isHovered = hoveredWorkflowKey === key}
  <button
    type="button"
    aria-current={isActive ? 'true' : undefined}
    data-testid={`base-mockup-workflow-scope-${scope}`}
    onclick={() => (workflowScope = scope)}
    onpointerenter={() => hoverWorkflow(key)}
    onpointerleave={() => hoverWorkflow(null)}
    style={`display:flex; flex:0 0 auto; align-items:center; gap:9px; box-sizing:border-box; width:100%; min-width:0; height:32px; padding:0 10px 0 9px; border:0; border-radius:var(--cthulhu-ui-radius-control); background:${getWorkflowScopeFill(isActive, isHovered)}; color:${isActive || isHovered ? 'var(--ui-normal-text)' : 'var(--ui-hoverable-text)'}; text-align:left; transition:background-color var(--ui-animation-duration-fast) ease-out;`}
  >
    <Icon size={16} style={`flex:0 0 auto; color:${iconColor};`} aria-hidden="true" />
    <span class="truncate text-sm" style={`flex:1 1 auto; min-width:0; font-weight:${isActive ? 'var(--font-weight-semibold)' : 'inherit'};`}>{label}</span>
    {#if scopeHoldsStagedWorkflow(scope)}
      {@render StagedWorkflowDot()}
    {/if}
    <span class="text-xs"
      style={`flex:0 0 auto; min-width:14px; text-align:right; color:${count === 0 ? 'var(--ui-muted-text)' : 'var(--ui-secondary-text)'};`}>{count}</span>
  </button>
{/snippet}

<!-- Columns layout preview: the workflow text with its Prompt Text slot, or the composed copy. -->
{#snippet WorkflowPreview()}
  <aside aria-label="Preview"
    style="display:flex; flex-direction:column; min-width:0; min-height:0; border-left:1px solid var(--ui-card-nested-border); background:var(--ui-card-normal-surface);">
    {#if previewWorkflowEntry}
      {@const entry = previewWorkflowEntry}
      {@const composedText = entry.workflow.text.replaceAll('[[PROMPT_TEXT]]', previewTaskText)}
      {@const tokenCount = getTokenCount(workflowPreviewMode === 'combined' ? composedText : entry.workflow.text)}
      <div style="display:flex; flex-direction:column; gap:4px; padding:14px 16px 12px;">
        <div style="display:flex; align-items:center; gap:8px; min-width:0;">
          <span class="truncate text-base font-semibold" style="flex:1 1 auto; min-width:0; color:var(--ui-normal-text);">{entry.workflow.title}</span>
          {#if favoriteWorkflowIds.has(entry.workflow.id)}
            <Star size={15} fill="currentColor" style="flex:0 0 auto; color:var(--ui-favorite-icon-glyph);" aria-label="Favorite" />
          {/if}
        </div>
        <span class="text-xs" style="display:flex; align-items:center; gap:6px; min-width:0; color:var(--ui-muted-text);">
          <FolderOpen size={13} style="flex:0 0 auto; color:var(--ui-muted-icon-glyph);" aria-hidden="true" />
          <span class="truncate">{getWorkflowPath(entry)}</span>
        </span>
      </div>
      <div style="display:flex; padding:0 16px 10px;">
        <ButtonBarSelector
          label="Preview"
          items={workflowPreviewModeItems}
          selectedId={workflowPreviewMode}
          onselect={(id) => (workflowPreviewMode = id)}
        />
      </div>
      <!-- Pre-wrapped text keeps the workflow's own line breaks, so the segments sit on one line in the markup. -->
      <div class="text-sm leading-6"
        style="flex:1 1 auto; min-height:0; overflow-y:auto; margin:0 16px; padding:10px 12px; border:1px solid var(--ui-neutral-normal-border); border-radius:var(--cthulhu-ui-radius-control); background:var(--ui-editor-content-surface); color:var(--ui-secondary-text); white-space:pre-wrap; overflow-wrap:anywhere; font-family:'Cascadia Code', Consolas, monospace;"
      >{#each entry.workflow.text.split('[[PROMPT_TEXT]]') as segment, segmentIndex (segmentIndex)}{#if segmentIndex > 0}{#if workflowPreviewMode === 'combined'}<span style="color:var(--ui-normal-text); background:var(--ui-accent-action-fill); box-shadow:0 0 0 1px var(--ui-accent-muted-border); border-radius:3px;">{previewTaskText}</span>{:else}<span class="text-xs leading-5 font-semibold" style="display:inline-block; padding:0 7px; border:1px solid var(--ui-accent-normal-border); border-radius:4px; background:var(--ui-accent-action-fill); color:var(--ui-accent-normal-text); font-family:Aptos, 'Segoe UI Variable', 'Segoe UI', sans-serif;">Prompt Text</span>{/if}{/if}{segment}{/each}</div>
      <div class="text-xs" style="display:flex; align-items:center; gap:6px; min-width:0; padding:10px 16px 12px; color:var(--ui-muted-text);">
        <span>{tokenCount} {tokenCount === 1 ? 'token' : 'tokens'}</span>
        {#if isCurrentWorkflow(entry.workflow.id)}
          <SeparatorDot />
          <span style="display:inline-flex; align-items:center; gap:4px; color:var(--ui-success-normal-text);">
            <Check size={12} aria-hidden="true" />Current workflow
          </span>
        {/if}
      </div>
    {:else}
      <div style="display:flex; flex-direction:column; gap:4px; padding:14px 16px 12px;">
        <span class="text-base font-semibold" style="color:var(--ui-normal-text);">{NO_TEMPLATE_LABEL}</span>
        <span class="text-xs" style="color:var(--ui-muted-text);">Use the task exactly as written</span>
      </div>
      <div class="text-sm leading-6"
        style="flex:1 1 auto; min-height:0; overflow-y:auto; margin:0 16px; padding:10px 12px; border:1px solid var(--ui-neutral-normal-border); border-radius:var(--cthulhu-ui-radius-control); background:var(--ui-editor-content-surface); color:var(--ui-secondary-text); white-space:pre-wrap; overflow-wrap:anywhere; font-family:'Cascadia Code', Consolas, monospace;"
      >{previewTaskText}</div>
      <div class="text-xs" style="padding:10px 16px 12px; color:var(--ui-muted-text);">
        {getTokenCount(previewTaskText)} {getTokenCount(previewTaskText) === 1 ? 'token' : 'tokens'}
      </div>
    {/if}
  </aside>
{/snippet}

<!-- Columns layout: collection rail, the chosen collection's options, and a live preview. -->
{#snippet WorkflowColumnsLayout()}
  {@const groups = getScopeWorkflowGroups(workflowScope)}
  {@const isFlatScope = workflowScope === 'recent' || workflowScope === 'favorites'}
  <div
    style="display:grid; grid-template-columns:224px minmax(0, 1fr) 340px; height:min(540px, calc(100vh - 300px)); min-height:0; overflow:hidden; border:1px solid var(--ui-card-nested-border); border-radius:var(--cthulhu-ui-radius-card); background:var(--ui-card-solid-surface);"
  >
    <nav aria-label="Workflow collections"
      style="display:flex; flex-direction:column; gap:1px; min-height:0; overflow-y:auto; padding:8px; border-right:1px solid var(--ui-card-nested-border); background:var(--ui-card-normal-surface);">
      {@render WorkflowScopeRow('recent', Clock, 'Recent', recentWorkflowEntries.length, 'var(--ui-secondary-icon-glyph)')}
      {@render WorkflowScopeRow('favorites', Star, 'Favorites', favoriteWorkflowEntries.length, 'var(--ui-favorite-icon-glyph)')}
      {@render WorkflowScopeRow('all', Library, 'All Workflows', searchedWorkflowEntries.length, 'var(--ui-secondary-icon-glyph)')}
      <div class="text-xs font-semibold" style="flex:0 0 auto; padding:14px 9px 6px; color:var(--ui-muted-text);">Collections</div>
      {#each templateCollections as collection (collection.id)}
        {@render WorkflowScopeRow(collection.id, workflowScope === collection.id ? FolderOpen : Folder, collection.title,
          getCollectionWorkflowEntries(collection.id).length, 'var(--ui-secondary-icon-glyph)')}
      {/each}
    </nav>

    <section aria-label={getScopeTitle(workflowScope)} style="display:flex; flex-direction:column; min-width:0; min-height:0;">
      <div style="flex:0 0 auto; padding:10px 10px 0;">
        {@render NoWorkflowOption('columns:none')}
      </div>
      <div style="display:flex; flex:0 0 auto; align-items:baseline; gap:8px; min-width:0; padding:14px 16px 6px;">
        <span class="truncate text-base font-semibold" style="color:var(--ui-normal-text);">{getScopeTitle(workflowScope)}</span>
        <span class="text-xs" style="flex:0 0 auto; color:var(--ui-muted-text);">{getWorkflowCountLabel(getScopeEntries(workflowScope).length)}</span>
      </div>
      <div style="display:flex; flex:1 1 auto; flex-direction:column; gap:2px; min-height:0; overflow-y:auto; padding:0 10px 10px;">
        {#each groups as group (group.id)}
          {#if group.title}
            <div style="display:flex; flex:0 0 auto; align-items:center; gap:7px; min-width:0; padding:12px 6px 5px;">
              {#if workflowScope === 'all'}
                <FolderOpen size={14} style="flex:0 0 auto; color:var(--ui-secondary-icon-glyph);" aria-hidden="true" />
              {:else}
                <Folder size={14} style="flex:0 0 auto; color:var(--ui-secondary-icon-glyph);" aria-hidden="true" />
              {/if}
              <span class="truncate text-xs font-semibold" style="color:var(--ui-secondary-text);">{group.title}</span>
              <span class="text-xs" style="flex:0 0 auto; color:var(--ui-muted-text);">{group.entries.length}</span>
              <span aria-hidden="true" style="flex:1 1 auto; height:1px; background:var(--ui-neutral-muted-border);"></span>
            </div>
          {/if}
          {#each group.entries as entry (entry.workflow.id)}
            {@render WorkflowOptionRow(entry, `columns:${group.id}`, isFlatScope || isWorkflowSearchActive)}
          {/each}
        {:else}
          {@render WorkflowEmptyState(workflowScope)}
        {/each}
      </div>
    </section>

    {@render WorkflowPreview()}
  </div>
{/snippet}

<!-- List layout: recent workflows, then every collection as a collapsible section with one-line options. -->
{#snippet WorkflowListLayout()}
  <div style="display:flex; flex-direction:column; gap:10px; height:min(540px, calc(100vh - 300px)); min-height:0;">
    {@render NoWorkflowOption('list:none')}
    <div style="display:flex; flex:1 1 auto; flex-direction:column; gap:8px; min-height:0; overflow-y:auto; padding-right:4px;">
      {#if !isWorkflowSearchActive && recentWorkflowEntries.length > 0}
        <div style="flex:0 0 auto; border:1px solid var(--ui-card-nested-border); border-radius:var(--cthulhu-ui-radius-card); background:var(--ui-card-solid-surface);">
          <div style="display:flex; align-items:center; gap:9px; height:40px; padding:0 14px 0 12px; border-bottom:1px solid var(--ui-card-nested-border); border-radius:var(--cthulhu-ui-radius-card) var(--cthulhu-ui-radius-card) 0 0; background:var(--ui-card-normal-surface);">
            <Clock size={16} style="flex:0 0 auto; color:var(--ui-secondary-icon-glyph);" aria-hidden="true" />
            <span class="text-sm font-semibold" style="flex:1 1 auto; color:var(--ui-normal-text);">Recent</span>
            <span class="text-xs" style="color:var(--ui-muted-text);">{recentWorkflowEntries.length}</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:1px; padding:5px;">
            {#each recentWorkflowEntries.slice(0, 3) as entry (entry.workflow.id)}
              {@render WorkflowCompactRow(entry, 'list:recent', `${entry.collection.title} · ${entry.usedLabel}`)}
            {/each}
          </div>
        </div>
      {/if}

      {#each templateCollections as collection (collection.id)}
        {@const entries = getCollectionWorkflowEntries(collection.id)}
        {@const isExpanded = isWorkflowSearchActive || !collapsedWorkflowCollectionIds.has(collection.id)}
        {@const headerKey = `list:header:${collection.id}`}
        {#if entries.length > 0}
          <div style="flex:0 0 auto; border:1px solid var(--ui-card-nested-border); border-radius:var(--cthulhu-ui-radius-card); background:var(--ui-card-solid-surface);">
            <button
              type="button"
              aria-expanded={isExpanded}
              disabled={isWorkflowSearchActive}
              onclick={() => toggleWorkflowCollection(collection.id)}
              onpointerenter={() => hoverWorkflow(headerKey)}
              onpointerleave={() => hoverWorkflow(null)}
              style={`position:sticky; top:0; z-index:1; display:flex; align-items:center; gap:9px; box-sizing:border-box; width:100%; height:40px; padding:0 14px 0 8px; border:0; border-bottom:${isExpanded ? '1px solid var(--ui-card-nested-border)' : '0'}; border-radius:${isExpanded ? 'var(--cthulhu-ui-radius-card) var(--cthulhu-ui-radius-card) 0 0' : 'var(--cthulhu-ui-radius-card)'}; background:${hoveredWorkflowKey === headerKey ? 'oklch(0.235 0 0)' : 'var(--ui-card-normal-surface)'}; color:var(--ui-normal-text); text-align:left; cursor:default;`}
            >
              <ChevronRight size={16}
                style={`flex:0 0 auto; color:var(--ui-hoverable-icon-glyph); transform:rotate(${isExpanded ? 90 : 0}deg); transition:transform var(--ui-animation-duration-fast) ease-out;`}
                aria-hidden="true" />
              {#if isExpanded}
                <FolderOpen size={16} style="flex:0 0 auto; color:var(--ui-secondary-icon-glyph);" aria-hidden="true" />
              {:else}
                <Folder size={16} style="flex:0 0 auto; color:var(--ui-secondary-icon-glyph);" aria-hidden="true" />
              {/if}
              <span class="truncate text-sm font-semibold" style="flex:1 1 auto; min-width:0;">{collection.title}</span>
              {#if scopeHoldsStagedWorkflow(collection.id) && !isExpanded}
                {@render StagedWorkflowDot()}
              {/if}
              <span class="text-xs" style="flex:0 0 auto; color:var(--ui-muted-text);">{getWorkflowCountLabel(entries.length)}</span>
            </button>
            {#if isExpanded}
              <div style="display:flex; flex-direction:column; gap:1px; padding:5px;">
                {#each entries as entry (entry.workflow.id)}
                  {@render WorkflowCompactRow(entry, `list:${collection.id}`, entry.category?.title ?? '')}
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      {/each}

      {#if searchedWorkflowEntries.length === 0}
        {@render WorkflowEmptyState('all')}
      {/if}
    </div>
  </div>
{/snippet}

<!-- Cards layout filter chip: a shortcut list or one workflow collection. -->
{#snippet WorkflowScopeChip(scope: MockWorkflowScope, Icon: LucideIcon | null, label: string, count: number, iconColor: string)}
  {@const key = `chip:${scope}`}
  {@const isActive = workflowScope === scope}
  {@const isHovered = hoveredWorkflowKey === key}
  <button
    type="button"
    aria-pressed={isActive}
    data-testid={`base-mockup-workflow-chip-${scope}`}
    onclick={() => (workflowScope = scope)}
    onpointerenter={() => hoverWorkflow(key)}
    onpointerleave={() => hoverWorkflow(null)}
    style={`display:inline-flex; flex:0 0 auto; align-items:center; gap:6px; box-sizing:border-box; height:30px; padding:0 11px; border:1px solid ${isActive ? 'var(--ui-neutral-focus-border)' : 'var(--ui-neutral-normal-border)'}; border-radius:999px; background:${getWorkflowScopeFill(isActive, isHovered)}; color:${isActive || isHovered ? 'var(--ui-normal-text)' : 'var(--ui-hoverable-text)'}; transition:background-color var(--ui-animation-duration-fast) ease-out;`}
  >
    {#if Icon}
      <Icon size={14} style={`flex:0 0 auto; color:${iconColor};`} aria-hidden="true" />
    {/if}
    <span class="text-sm" style={`font-weight:${isActive ? 'var(--font-weight-semibold)' : 'inherit'};`}>{label}</span>
    <span class="text-xs" style="color:var(--ui-muted-text);">{count}</span>
    {#if scopeHoldsStagedWorkflow(scope)}
      {@render StagedWorkflowDot()}
    {/if}
  </button>
{/snippet}

<!-- Cards layout: filter chips over a grid of workflow cards, grouped by collection or category. -->
{#snippet WorkflowCardsLayout()}
  {@const groups = getScopeWorkflowGroups(workflowScope)}
  {@const isFlatScope = workflowScope === 'recent' || workflowScope === 'favorites'}
  <div style="display:flex; flex-direction:column; gap:12px; height:min(560px, calc(100vh - 300px)); min-height:0;">
    <div role="group" aria-label="Workflow collections" style="display:flex; flex:0 0 auto; flex-wrap:wrap; align-items:center; gap:6px;">
      {@render WorkflowScopeChip('recent', Clock, 'Recent', recentWorkflowEntries.length, 'var(--ui-secondary-icon-glyph)')}
      {@render WorkflowScopeChip('favorites', Star, 'Favorites', favoriteWorkflowEntries.length, 'var(--ui-favorite-icon-glyph)')}
      {@render WorkflowScopeChip('all', Library, 'All', searchedWorkflowEntries.length, 'var(--ui-secondary-icon-glyph)')}
      <span aria-hidden="true" style="flex:0 0 auto; width:1px; height:18px; margin:0 4px; background:var(--ui-neutral-normal-border);"></span>
      {#each templateCollections as collection (collection.id)}
        {@render WorkflowScopeChip(collection.id, null, collection.title, getCollectionWorkflowEntries(collection.id).length, '')}
      {/each}
    </div>
    <div style="flex:1 1 auto; min-height:0; overflow-y:auto; padding-right:4px;">
      {#each groups as group, groupIndex (group.id)}
        {#if group.title}
          <div style={`display:flex; align-items:center; gap:8px; min-width:0; padding:${groupIndex === 0 ? '2px' : '18px'} 2px 8px;`}>
            {#if workflowScope === 'all'}
              <FolderOpen size={15} style="flex:0 0 auto; color:var(--ui-secondary-icon-glyph);" aria-hidden="true" />
            {:else}
              <Folder size={15} style="flex:0 0 auto; color:var(--ui-secondary-icon-glyph);" aria-hidden="true" />
            {/if}
            <span class="truncate text-sm font-semibold" style="color:var(--ui-normal-text);">{group.title}</span>
            <span class="text-xs" style="flex:0 0 auto; color:var(--ui-muted-text);">{getWorkflowCountLabel(group.entries.length)}</span>
            <span aria-hidden="true" style="flex:1 1 auto; height:1px; margin-left:4px; background:var(--ui-neutral-muted-border);"></span>
          </div>
        {/if}
        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(214px, 1fr)); gap:10px;">
          {#if groupIndex === 0}
            {@render NoWorkflowCard()}
          {/if}
          {#each group.entries as entry (entry.workflow.id)}
            {@render WorkflowCard(entry, `cards:${group.id}`, isFlatScope || isWorkflowSearchActive)}
          {/each}
        </div>
      {:else}
        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(214px, 1fr)); gap:10px;">
          {@render NoWorkflowCard()}
        </div>
        {@render WorkflowEmptyState(workflowScope)}
      {/each}
    </div>
  </div>
{/snippet}

<div class="base-app-body" data-dragging={dragSource ? 'true' : 'false'} data-testid="base-prompt-collection-shell">
  {#if dragSource}
    <div class="base-drag-ghost" style={`left:${dragPosition.x}px; top:${dragPosition.y}px;`} aria-hidden="true">
      {#if dragSource.kind === 'category'}<Folder size={16} />{:else if dragSource.isNote}<Notebook size={16} />{:else}<FileText size={16} />{/if}
      <span class="text-sm">{dragSource.title}</span>
    </div>
  {/if}

  <!-- Tab Collection Sidebar: the collection title and Show All, the button bar, and the status accordion. -->
  <aside class="base-app-sidebar" style:flex-basis={`${sidebarWidth}px`} bind:this={sidebarElement}
    data-testid="base-mockup-sidebar">
    <header class="base-sidebar-header">
      <!-- The 18px line matches the live sidebar header so the title shares Show All's text baseline. -->
      <div class="base-sidebar-title-group text-sm leading-4.5">
        <FileText size={16} class="base-sidebar-title-icon" aria-hidden="true" />
        <h2 class="base-sidebar-title min-w-0 truncate">{rootTitle}</h2>
      </div>
      <Button text="Show All" appearance="outline" borderless icon={LayoutGrid} class="base-show-all-button" />
    </header>
    <Separator />

    <div class="base-sidebar-button-bar">
      <div class="base-sidebar-button-bar-actions">
        <IconButton icon={ArrowUpToLine} label="Go to Top" title="Go to Top" borderless baseVariant="dim" onclick={goToTop} />
        <IconButton
          icon={areAllTreeCategoriesCollapsed ? ChevronsUpDown : ChevronsDownUp}
          label={areAllTreeCategoriesCollapsed ? 'Expand All Categories' : 'Collapse All Categories'}
          title={areAllTreeCategoriesCollapsed ? 'Expand All Categories' : 'Collapse All Categories'}
          borderless
          baseVariant="dim"
          onclick={toggleAllTreeCategories}
        />
        <IconButton icon={Check} label="Show Completed Tasks" title="Show Completed Tasks" borderless baseVariant="dim"
          active={shownFinalGroups.Completed} onclick={() => toggleFinalGroup('Completed')} />
        <IconButton icon={Archive} label="Show Archived Tasks" title="Show Archived Tasks" borderless baseVariant="dim"
          active={shownFinalGroups.Archived} onclick={() => toggleFinalGroup('Archived')} />
        <DropdownPopupSimple label="Selected Collection Actions" items={collectionActionItems}
          testId="base-mockup-collection-actions-menu" onselect={selectCollectionAction}>
          {#snippet trigger(dropdown)}
            <IconButton
              icon={MoreHorizontal}
              label="Selected Collection Actions"
              title="Selected Collection Actions"
              borderless
              baseVariant="dim"
              active={dropdown.open}
              ariaHaspopup={dropdown.ariaHaspopup}
              ariaExpanded={dropdown.ariaExpanded}
              buttonAction={dropdown.triggerAction}
              testId="base-mockup-collection-actions-button"
              onclick={dropdown.toggle}
            />
          {/snippet}
        </DropdownPopupSimple>
      </div>
    </div>

    <div class="base-accordion" bind:this={accordionElement}>
      {#each resolvedAccordionSections as section (section.group)}
        {@const headerTarget = getStatusHeaderDropTarget(section.group)}
        <section class="base-accordion-section" data-expanded={section.expanded ? 'true' : 'false'}
          data-bottom-anchored={isAccordionSectionBottomAnchored(section.group) ? 'true' : 'false'}
          style={`--base-accordion-section-height:${accordionHeights[section.group] ?? ACCORDION_COLLAPSED_HEIGHT_PX}px;`}>
          {#if canResizeAccordionSection(section.group)}
            <ResizeSash
              orientation="horizontal"
              isDragging={accordionDragGroup === section.group}
              label={`Resize ${section.group} section`}
              tabindex={-1}
              onpointerdown={(event) => startAccordionResize(section.group, event)}
            />
          {/if}
          <!-- Dropping an entry on a header moves it into that status group. -->
          <button type="button" class="base-accordion-header" aria-expanded={section.expanded}
            data-drop-state={activeDrop?.key === headerTarget.key ? activeDrop.isBlocked ? 'blocked' : 'over' : 'idle'}
            use:mockDropTarget={headerTarget}
            onclick={() => toggleAccordionSection(section.group)}>
            <span class="base-accordion-chevron"><ChevronRight size={20} aria-hidden="true" /></span>
            <IconCell icon={groupIcons[section.group]} iconClass="base-accordion-icon" variant="small" />
            <span class="base-accordion-label min-w-0 truncate text-sm leading-5">{section.group}</span>
            <span class="base-accordion-count text-xs leading-4.5">{groupCounts[section.group]}</span>
          </button>
          <div class="base-accordion-content" hidden={!section.expanded}>
            {@render StatusTree(section.group)}
          </div>
        </section>
      {/each}
    </div>

    <ResizeSash
      orientation="vertical"
      label="Resize sidebar"
      isDragging={isResizingSidebar}
      tabindex={-1}
      onpointerdown={startSidebarResize}
    />
  </aside>

<div class="base-main-surface">
<main class="base-prompt-collection-mockup" data-testid="base-prompt-collection-mockup">
  <div class="base-header-bar">
    <!-- Project, collection, status group, and the category at the sample point; the project segment is inert. -->
    <div class="base-breadcrumb text-sm">
      <button type="button" class="base-breadcrumb-segment">{projectName}</button>
      <span class="base-breadcrumb-separator mx-1 px-2">/</span>
      <button type="button" class="base-breadcrumb-segment" onclick={goToTop}>{rootTitle}</button>
      <span class="base-breadcrumb-separator mx-1 px-2">/</span>
      <button type="button" class="base-breadcrumb-segment" onclick={goToTop}>{screenMode}</button>
      {#if breadcrumbCategory}
        <span class="base-breadcrumb-separator mx-1 px-2">/</span>
        <button type="button" class="base-breadcrumb-segment" onclick={() => {
          selection = { kind: 'category', id: breadcrumbCategory.id }
          isSelectionManual = true
          revealCategoryInScreen(document.getElementById(`base-category-card-${breadcrumbCategory.id}`))
        }}>{breadcrumbCategory.title}</button>
      {/if}
    </div>
    <IconButton icon={Search} label="Find in Collection (Control + F)" title="Find in Collection (Control + F)" size="compact"
      borderless onclick={() => { findOpen = !findOpen }} />
  </div>

  {#if findOpen}
    <div class="base-find-widget text-sm" role="search" aria-label="Find in Collection" data-no-results={findQuery.length > 0 && !findMatches.length}>
      <textarea class="text-sm" aria-label="Find" placeholder="Find" rows="1" wrap="off" spellcheck="false" bind:this={findInput} bind:value={findQuery}
        onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); revealFindMatch(event.shiftKey ? -1 : 1) } }}></textarea>
      <span class="text-xs">{findMatches.length ? `${findIndex + 1} of ${findMatches.length}` : 'No results'}</span>
      <button type="button" class="base-find-button codicon codicon-find-previous-match" title="Find Previous" aria-label="Find Previous" disabled={!findMatches.length} onclick={() => revealFindMatch(-1)}></button>
      <button type="button" class="base-find-button codicon codicon-find-next-match" title="Find Next" aria-label="Find Next" disabled={!findMatches.length} onclick={() => revealFindMatch(1)}></button>
      <button type="button" class="base-find-button codicon codicon-widget-close" title="Close" aria-label="Close find" onclick={() => { findOpen = false }}></button>
    </div>
  {/if}
  <!-- Scrolling records the group's offset, updates the breadcrumb, and moves the tree selection with the midline row;
       wheel and scrollbar input release a selection held by the tree, breadcrumb, or a focused card. -->
  <div class="base-content-viewport" data-drop-clip bind:this={viewport} bind:clientHeight={viewportHeight}
    onscroll={() => {
      if (viewport) scrollTopByMode[screenMode] = viewport.scrollTop
      updateBreadcrumb()
      if (!isSelectionManual) followMidlineRow()
    }}
    use:releaseSelectionOnUserScroll>
    <section class="base-root-header" data-follow-row="header">
      <div class="base-root-title-row">
        <PageHeader icon={FileText} title={rootTitle} titleTooltip={rootTitle} subtitle="Tasks">
          {#snippet titleAction()}
            <IconButton icon={Pencil} label="Rename collection" title="Rename collection" size="compact-large-icon"
              baseVariant="muted" hoverVariant="glyph" testId="base-mockup-rename-collection" onclick={openRenameDialog} />
          {/snippet}
        </PageHeader>
      </div>

      <div class="base-root-toolbar">
        <ButtonBarSelector label="Filter tasks" items={statusFilterItems} selectedId={screenMode} onselect={selectGroup} />
        <ButtonBar>
          <ToolbarButton
            class="base-categories-button"
            icon={FolderCog}
            iconSize={18}
            text="Categories"
            aria-label="Manage categories"
            title="Manage categories"
            borderless
            testId="base-mockup-manage-categories"
            onclick={() => openManageCategories()}
          />
          <span class="base-root-action-divider" aria-hidden="true"></span>
          <IconButton class="base-delete-collection-button" icon={Trash2} label="Delete collection" title="Delete collection"
            borderless hoverVariant="danger" testId="base-mockup-delete-collection" onclick={requestCollectionDelete} />
        </ButtonBar>
      </div>
    </section>

    <div class="base-entry-flow">
      {#if isFinalMode}
        {#if finalizedPrompts.length}{@render Divider()}{/if}
        {#each finalizedPrompts as prompt (prompt.id)}
          {@render PromptCard(prompt)}
          {@render Divider()}
        {/each}
      {:else}
        {@render Divider(undefined, undefined, !visiblePrompts(rootPrompts).length ? categories[0]?.id : undefined)}
        {#each visiblePrompts(rootPrompts) as prompt, promptIndex (prompt.id)}
          {@render PromptCard(prompt)}
          {@render Divider(undefined, prompt.id, promptIndex === visiblePrompts(rootPrompts).length - 1 ? categories[0]?.id : undefined)}
        {/each}
        <div class="base-categories-inset">
          {#each categories as category, categoryIndex (category.id)}
            {@const separatorTarget = getCategorySeparatorDropTarget(category.id, categories[categoryIndex + 1]?.id ?? null)}
            {@render CategoryCard(category)}
            <div class="base-final-gap" use:mockDropTarget={separatorTarget}>
              {#if activeDrop?.key === separatorTarget.key}
                {@render MoveHereIndicator(activeDrop.isBlocked)}
              {:else}
                <Separator />
              {/if}
            </div>
          {/each}
        </div>
      {/if}
      {#if !allPrompts.some((prompt) => matchesGroup(prompt)) && (isFinalMode || !categories.length)}
        <div class="base-empty">
          <p>No {screenMode.toLowerCase()} tasks in this collection.</p>
          {#if !isFinalMode}<p class="base-empty-detail text-sm">Click the Add Task button to create your first task.</p>{/if}
        </div>
      {/if}
    </div>
    <div style={`height:${Math.ceil(viewportHeight * 0.75 / 4) * 4}px;`} aria-hidden="true"></div>
  </div>
</main>
</div>
</div>

<ManagementDialog
  bind:open={isManageCategoriesOpen}
  icon={FolderCog}
  title="Manage Categories"
  subtitle={rootTitle}
  listLabel="All Categories"
  items={managementItems}
  selectedId={selectedCategoryId}
  addText="New Category"
  itemTestIdPrefix="base-mockup-manage-category"
  addTestId="base-mockup-manage-categories-new"
  submitTestId="base-mockup-manage-categories-save"
  cancelTestId="base-mockup-manage-categories-close"
  isSubmitting={false}
  canSubmit={managementDraftsValid && managementHasChanges}
  hasChanges={managementHasChanges}
  submissionError={null}
  onselect={(id) => { selectedCategoryId = id }}
  onadd={() => { void addCategoryDraft() }}
  oncancel={resetManageCategories}
  onsubmit={saveCategoryDrafts}
>
  {#if selectedCategoryDraft}
    {#key selectedCategoryDraft.id}
      <div class="min-w-0">
        <Row icon={Folder} label={selectedCategoryDraft.title.trim() || 'New Category'} detail="Category settings" class="mb-[22px]">
          {#snippet trailing()}
            <IconButton icon={Trash2} label="Delete category" title="Delete category" hoverVariant="danger"
              onclick={deleteSelectedCategoryDraft} />
          {/snippet}
        </Row>

        <div class="grid gap-[17px]">
          <div>
            <TitleSubtitleStack class="mb-[7px]">
              <div class="flex items-center gap-1">
                <Title title="Category Name" variant="small" />
                <span class="text-sm leading-5 text-[var(--ui-muted-text)]">*</span>
              </div>
              <Subtitle id="base-manage-category-name-help" text="Required. Names must be unique in this collection." />
            </TitleSubtitleStack>
            <FloatingValidationMessage message={selectedCategoryNameError}>
              <TextInput
                bind:ref={managementNameInput}
                class="w-full"
                bind:value={selectedCategoryDraft.title}
                aria-label="Category Name"
                aria-invalid={selectedCategoryNameError ? 'true' : undefined}
                aria-describedby="base-manage-category-name-help"
                oninput={() => { if (selectedCategoryDraft) selectedCategoryDraft.hasInteracted = true }}
              />
            </FloatingValidationMessage>
          </div>

          <div>
            <TitleSubtitleStack class="mb-[7px]">
              <Title title="Short Description" variant="small" />
              <Subtitle id="base-manage-category-description-help" text="A brief summary to help you recognize this category." />
            </TitleSubtitleStack>
            <TextInput class="w-full" bind:value={selectedCategoryDraft.shortDescription} aria-label="Short Description"
              aria-describedby="base-manage-category-description-help" />
          </div>

          <div>
            <TitleSubtitleStack class="mb-[7px]">
              <Title title="Initial Prompt Text" variant="small" />
              <Subtitle text="New tasks in this category start with this text." />
            </TitleSubtitleStack>
            <div class="base-management-markdown-editor overflow-hidden rounded-[var(--cthulhu-ui-radius-control)] border bg-[var(--ui-editor-content-surface)]">
              <div class="base-monaco-host" use:mountMockupMonaco={selectedCategoryDraft}></div>
            </div>
          </div>
        </div>
      </div>
    {/key}
  {/if}
</ManagementDialog>

<Dialog
  bind:open={isRenameDialogOpen}
  class="w-full max-w-[520px]"
  icon={Pencil}
  title="Rename Collection"
  subtitle="Change the name shown in the app and on disk."
  submitText="Rename Collection"
  submitDisabled={isRenameDisabled}
  submitVariant="accent"
  onsubmit={submitRename}
>
  <div class="base-name-dialog-fields grid min-w-0 gap-[17px] px-4 py-4">
    <div>
      <TitleSubtitleStack class="mb-[7px]">
        <div class="flex items-center gap-1">
          <Title title="Collection Name" variant="small" />
          <span class="text-sm leading-5 text-[var(--ui-muted-text)]">*</span>
        </div>
        <Subtitle id="base-rename-collection-help" text="Required. Names must be unique within this project." />
      </TitleSubtitleStack>
      <FloatingValidationMessage message={renameErrorMessage}>
        <TextInput
          class="w-full"
          placeholder="Name..."
          bind:value={renameValue}
          aria-label="Collection Name"
          aria-invalid={renameErrorMessage ? 'true' : undefined}
          aria-describedby="base-rename-collection-help"
          oninput={() => { hasRenameInteracted = true }}
        />
      </FloatingValidationMessage>
    </div>
  </div>
</Dialog>

{#if confirmation}
  {@const activeConfirmation = confirmation}
  <ConfirmationDialog
    bind:open={isConfirmationOpen}
    title={activeConfirmation.title}
    subtitle={activeConfirmation.subtitle}
    description={activeConfirmation.description}
    confirmText={activeConfirmation.confirmText}
    variant={activeConfirmation.variant}
    icon={activeConfirmation.icon}
    closeOnOutsideClick={activeConfirmation.closeOnOutsideClick}
    typedConfirmationAction={activeConfirmation.typedConfirmationAction}
    oncancel={() => activeConfirmation.oncancel?.()}
    onconfirm={() => {
      isConfirmationOpen = false
      activeConfirmation.onconfirm()
    }}
  />
{/if}

<Dialog
  bind:open={isTemplateDialogOpen}
  class={`base-template-dialog w-full ${workflowDialogWidthClass}`}
  icon={templateDialogMode === 'copy-with-template' ? CopyLayersIcon : Layers}
  title={templateDialogMode === 'copy-with-template' ? 'Copy with Workflow' : 'Set Workflow'}
  subtitle={templateDialogMode === 'copy-with-template'
    ? 'Click a workflow to set it and copy this task.'
    : 'Choose one workflow, or use the task exactly as written. Double-click an option to set it and copy the task.'}
  submitText="Set Workflow"
  submitIcon={Check}
  showSubmitButton={templateDialogMode === 'set-template'}
  oncancel={() => settleTemplateCopy(false)}
  onsubmit={confirmTemplateSelection}
>
  {#snippet secondaryActions()}
    {#if templateDialogMode === 'set-template'}
      <Button icon={Copy} text="Set Workflow and Copy" onclick={() => { void selectTemplateAndCopy(stagedTemplateId) }} />
    {/if}
  {/snippet}
  <!-- Picker options suppress native text highlighting during double-click selection. -->
  <div class="select-none" style="display:flex; flex-direction:column; gap:12px; min-width:0; padding-top:14px;"
    data-mode={templateDialogMode} data-layout={workflowLayout} data-testid="base-mockup-template-dialog">
    {@render WorkflowSelectorToolbar()}
    {#if workflowLayout === 'columns'}
      {@render WorkflowColumnsLayout()}
    {:else if workflowLayout === 'list'}
      {@render WorkflowListLayout()}
    {:else}
      {@render WorkflowCardsLayout()}
    {/if}
  </div>
</Dialog>

<style>
  /* ---- App body: chrome-colored sidebar beside the darker screen surface, as in AppShell ---- */

  .base-app-body {
    display: flex;
    height: 100%;
    min-height: 640px;
    background: var(--app-chrome-surface);
    color: var(--ui-normal-text);
  }

  /* Matches the live drag cursor and keeps text from selecting while an entry or category drags. */
  .base-app-body[data-dragging='true'],
  .base-app-body[data-dragging='true'] :global(*) {
    cursor: grabbing !important;
    user-select: none;
  }

  .base-app-sidebar {
    --base-sidebar-left-inset: 2px;

    position: relative;
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    border-top: 1px solid var(--ui-neutral-hover-border);
    border-right: 1px solid var(--ui-neutral-hover-border);
    user-select: none;
  }

  .base-main-surface {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: clip;
    background: var(--background);
    border-top: 1px solid var(--ui-neutral-hover-border);
  }

  .base-prompt-collection-mockup {
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    width: 100%;
  }

  /* ---- Sidebar header and button bar ---- */

  /* 35px below the sidebar's top border puts the separator on the screen header bar's bottom border row. */
  .base-sidebar-header {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
    min-height: 35px;
    margin-left: var(--base-sidebar-left-inset);
    padding: 0 4px 0 10px;
  }

  .base-sidebar-title-group {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 4px;
    min-width: 0;
    font-weight: var(--font-weight-semibold);
  }

  /* With the group's 4px gap, the margin gives the 8px icon-to-title spacing of work tabs and tree rows. */
  .base-sidebar-title-group :global(.base-sidebar-title-icon) {
    flex: none;
    margin-right: 4px;
    color: var(--ui-hoverable-icon-glyph);
  }

  .base-sidebar-title {
    color: var(--ui-normal-text);
  }

  .base-sidebar-header :global(.base-show-all-button) {
    height: 32px;
    padding: 0 8px;
  }

  .base-sidebar-button-bar {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    min-height: 40px;
    margin-left: var(--base-sidebar-left-inset);
    padding: 4px 8px;
  }

  .base-sidebar-button-bar-actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
  }

  /* ---- Sidebar status accordion ---- */

  .base-accordion {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }

  /* Visible overflow lets tree-edge drop indicators overlap the adjacent status header slightly. */
  .base-accordion-section {
    position: relative;
    display: flex;
    flex: 0 0 var(--base-accordion-section-height);
    flex-direction: column;
    min-height: var(--base-accordion-section-height);
    overflow: visible;
  }

  .base-accordion-section[data-bottom-anchored='true'] {
    margin-top: auto;
  }

  .base-accordion-header {
    display: grid;
    flex: 0 0 36px;
    grid-template-columns: 24px 18px minmax(0, 1fr) auto;
    align-items: center;
    gap: 7px;
    width: 100%;
    height: 36px;
    padding: 0 12px 0 calc(6px + var(--base-sidebar-left-inset));
    border: 0;
    border-top: 1px solid var(--ui-neutral-muted-border);
    background: transparent;
    color: var(--ui-muted-text);
    cursor: pointer;
    text-align: left;
  }

  .base-accordion-header:is(:hover, :focus-visible) {
    color: var(--ui-normal-text);
  }

  .base-accordion-header[data-drop-state='over'] {
    background: var(--ui-info-normal-surface);
    box-shadow: inset 0 0 0 1px var(--ui-info-strong-border);
  }

  .base-accordion-header[data-drop-state='blocked'] {
    background: var(--ui-neutral-emphasis-surface);
    box-shadow: inset 0 0 0 1px var(--ui-neutral-emphasis-border);
  }

  .base-accordion-chevron {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--ui-muted-icon-glyph);
    transform: rotate(0deg);
  }

  .base-accordion-section[data-expanded='true'] .base-accordion-chevron {
    transform: rotate(90deg);
  }

  .base-accordion-header :global(.base-accordion-icon) {
    color: var(--ui-secondary-icon-glyph);
  }

  .base-accordion-label {
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.01em;
  }

  .base-accordion-count {
    color: var(--ui-muted-text);
    font-variant-numeric: tabular-nums;
  }

  .base-accordion-header:is(:hover, :focus-visible) .base-accordion-chevron,
  .base-accordion-header:is(:hover, :focus-visible) .base-accordion-count,
  .base-accordion-header:is(:hover, :focus-visible) :global(.base-accordion-icon) {
    color: var(--ui-normal-text);
  }

  .base-accordion-content {
    position: relative;
    z-index: var(--z-chrome);
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
    overflow: visible;
  }

  .base-accordion-content[hidden] {
    display: none;
  }

  /* ---- Prompt tree (also used by the template picker's rows) ---- */

  .base-sidebar-tree {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    margin-left: var(--base-sidebar-left-inset);
  }

  .base-tree-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  /* Approximates the live overlay scrollbar: a square 10px thumb on a clear track, shown while the tree is hovered. */
  .base-tree-scroll::-webkit-scrollbar {
    width: 10px;
  }

  .base-tree-scroll::-webkit-scrollbar-track {
    background: var(--ui-ghost-surface);
  }

  .base-tree-scroll::-webkit-scrollbar-thumb {
    border: 0;
    border-radius: 0;
  }

  .base-tree-scroll:not(:hover)::-webkit-scrollbar-thumb {
    background: var(--ui-ghost-surface);
  }

  .base-tree-bottom-spacer {
    position: relative;
    height: 16px;
  }

  .base-tree-empty {
    position: relative;
  }

  .base-tree-category-row,
  .base-tree-prompt-row {
    position: relative;
    width: 100%;
    padding-block: 1px;
  }

  /* Category rows and entry buttons share row geometry, colors, and row-state feedback. */
  .base-tree-row,
  .base-tree-prompt-button {
    width: 100%;
    height: 30px;
    border: 0;
    background: transparent;
    color: var(--ui-hoverable-text);
    transition:
      background-color var(--ui-animation-duration-fast) ease-out,
      color var(--ui-animation-duration-fast) ease-out;
  }

  .base-tree-row {
    position: relative;
    display: flex;
    align-items: center;
  }

  :is(.base-tree-row, .base-tree-prompt-button):is(
      [data-row-state='idle']:hover,
      [data-row-state='active'],
      [data-row-state='drag-active'],
      [data-row-state='dragging']
    ) {
    color: var(--ui-normal-text);
  }

  /* Row icons brighten one step in the same states that brighten the row text. */
  .base-tree-row:is(
      [data-row-state='idle']:hover,
      [data-row-state='active'],
      [data-row-state='drag-active'],
      [data-row-state='dragging']
    )
    :global(.base-tree-category-icon) {
    color: var(--ui-hoverable-icon-glyph);
  }

  :is(.base-tree-row, .base-tree-prompt-button)[data-row-state='idle']:hover {
    background-color: var(--ui-neutral-emphasis-surface);
  }

  /* Selected rows keep this brighter fill while hovered, since choosing a selected entry again does nothing. */
  :is(.base-tree-row, .base-tree-prompt-button):is([data-row-state='active'], [data-row-state='drag-active']) {
    background-color: var(--ui-neutral-selection-surface);
  }

  :is(.base-tree-row, .base-tree-prompt-button)[data-row-state='dragging'] {
    background-color: var(--ui-info-normal-surface);
  }

  .base-tree-toggle-button {
    position: absolute;
    inset: 0;
    z-index: var(--z-base);
    display: grid;
    grid-template-columns: 24px 18px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 100%;
    min-width: 0;
    padding: 0 12px 0 6px;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: left;
  }

  .base-tree-row :global(.base-tree-chevron) {
    border-radius: var(--cthulhu-ui-radius-control);
    color: var(--ui-hoverable-icon-glyph);
  }

  .base-tree-row:is(
      [data-row-state='idle']:hover,
      [data-row-state='active'],
      [data-row-state='drag-active'],
      :focus-within
    )
    :global(.base-tree-chevron) {
    color: var(--ui-normal-text);
  }

  .base-tree-row :global(.base-tree-category-icon) {
    color: var(--ui-secondary-icon-glyph);
    transition: color var(--ui-animation-duration-fast) ease-out;
  }

  .base-tree-action-slot {
    position: relative;
    z-index: var(--z-raised);
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: flex-end;
    margin-left: auto;
    margin-right: 14px;
    pointer-events: none;
  }

  .base-tree-category-actions {
    display: none;
    gap: 2px;
    pointer-events: auto;
  }

  .base-tree-row:is([data-row-state='idle']:hover, [data-row-state='active']:hover, :focus-within) .base-tree-toggle-button {
    padding-right: 56px;
  }

  .base-tree-row:is([data-row-state='idle']:hover, [data-row-state='active']:hover, :focus-within) .base-tree-category-actions {
    display: flex;
  }

  /* IconButton owns the Add action's geometry and idle colors; tree actions use faster feedback. */
  .base-tree-category-actions :global(.base-tree-action-button) {
    transition:
      background-color var(--ui-animation-duration-fast) ease-out,
      color var(--ui-animation-duration-fast) ease-out;
  }

  .base-tree-row:is([data-row-state='idle']:hover, [data-row-state='active'], [data-row-state='drag-active'], :focus-within)
    :global(.base-tree-action-button) {
    color: var(--ui-normal-text);
  }

  .base-tree-category-actions :global(.base-tree-action-button:hover) {
    background-color: var(--ui-neutral-normal-surface);
  }

  .base-tree-prompt-button {
    display: grid;
    grid-template-columns: calc(5px + 12px * var(--base-tree-indent, 1)) minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 0 22px 0 0;
    text-align: left;
  }

  .base-tree-prompt-content {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .base-tree-prompt-label {
    flex: 1 1 auto;
  }

  .base-tree-status-indicator {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: var(--z-raised);
    width: 2px;
    pointer-events: none;
  }

  /* Guide lines start 13px into the row and step 12px per level; they show while the tree is hovered or focused. */
  :is(.base-tree-prompt-button, .base-tree-inline-row) :global(.base-tree-gutter) {
    min-height: 30px;
    margin-left: 5px;
  }

  .base-sidebar-tree :global(.base-tree-gutter [data-indent-guide-line]) {
    opacity: 0;
    transition: opacity var(--ui-animation-duration-standard) ease-out;
  }

  .base-sidebar-tree:is(:hover, :focus-within) :global(.base-tree-gutter [data-indent-guide-line]) {
    opacity: 1;
  }

  .base-tree-inline-row {
    display: grid;
    grid-template-columns: calc(12px * var(--base-tree-indent)) minmax(0, 1fr);
    align-items: center;
    width: 100%;
    height: 24px;
  }

  .base-tree-inline-row :global(.base-tree-gutter) {
    min-height: 22px;
  }

  .base-tree-inline-button-wrap {
    display: flex;
    grid-column: 2;
    align-items: center;
    height: 22px;
    min-width: 0;
    padding-left: 12px;
  }

  .base-tree-inline-button-wrap :global(.base-tree-inline-button) {
    height: 100%;
    max-width: 100%;
  }

  /* Tree drop indicator: a chevron and line centered on the row edge, inset by the target's indent. */
  .base-tree-drop-indicator {
    position: absolute;
    right: 2px;
    left: calc(var(--base-drop-inset) - 10px);
    z-index: 3;
    height: 10px;
    pointer-events: none;
    transform: translateY(-50%);
  }

  .base-tree-drop-indicator[data-edge='top'] {
    top: 0;
  }

  .base-tree-drop-indicator[data-edge='bottom'] {
    top: 100%;
  }

  .base-tree-drop-indicator svg {
    display: block;
    overflow: visible;
  }

  .base-tree-drop-indicator :is(path, line) {
    fill: none;
    stroke: var(--ui-info-strong-border);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }

  .base-tree-drop-indicator[data-blocked='true'] :is(path, line) {
    stroke: var(--ui-muted-icon-glyph);
  }

  /* ---- Collection header bar and breadcrumb ---- */

  .base-header-bar {
    align-items: center;
    display: flex;
    flex: 0 0 36px;
    gap: 12px;
    height: 36px;
    justify-content: space-between;
    min-width: 0;
    padding: 0 24px;
    border-bottom: 1px solid var(--ui-neutral-muted-border);
  }

  .base-breadcrumb {
    align-items: center;
    color: var(--ui-muted-text);
    display: flex;
    font-weight: var(--font-weight-semibold);
    min-width: 0;
  }

  .base-breadcrumb-segment {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ui-muted-text);
    cursor: pointer;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: color var(--ui-animation-duration-standard);
  }

  .base-breadcrumb-segment:hover {
    color: var(--ui-hoverable-text);
  }

  .base-breadcrumb-segment:last-child {
    color: var(--ui-hoverable-text);
  }

  .base-breadcrumb-segment:last-child:hover {
    color: var(--ui-normal-text);
  }

  .base-breadcrumb-separator {
    color: var(--ui-neutral-emphasis-border);
  }

  /* ---- Screen viewport and collection header ---- */

  /* Matches the live virtual window's 24px left and 12px right scroll padding. */
  .base-content-viewport {
    flex: 1 1 auto;
    min-height: 0;
    min-width: 0;
    overflow-y: auto;
    padding-left: 24px;
    padding-right: 12px;
  }

  /* Approximates the live 14px reserved scrollbar: a square thumb on a clear track, shown while the screen is hovered. */
  .base-content-viewport::-webkit-scrollbar {
    width: 14px;
  }

  .base-content-viewport::-webkit-scrollbar-track {
    background: var(--ui-ghost-surface);
  }

  .base-content-viewport::-webkit-scrollbar-thumb {
    border: 0;
    border-radius: 0;
  }

  .base-content-viewport:not(:hover)::-webkit-scrollbar-thumb {
    background: var(--ui-ghost-surface);
  }

  .base-root-header {
    box-sizing: border-box;
    display: grid;
    gap: 18px;
    grid-template-rows: 60px 44px;
    height: 144px;
    min-width: 0;
    padding: 16px 0 6px;
  }

  .base-root-title-row {
    align-items: end;
    display: flex;
    gap: 16px;
    height: 60px;
    justify-content: space-between;
    min-width: 0;
    padding-inline: 24px;
  }

  .base-root-toolbar {
    align-items: center;
    display: flex;
    gap: 16px;
    justify-content: space-between;
    min-width: 0;
    padding-inline: 24px;
  }

  .base-root-toolbar :global(.base-categories-button) {
    gap: 8px;
    height: 34px;
    padding-inline: 12px;
  }

  .base-root-toolbar :global(.base-delete-collection-button) {
    height: 34px;
    width: 34px;
  }

  .base-root-action-divider {
    background: var(--ui-neutral-normal-border);
    height: 20px;
    margin-inline: 3px;
    width: 1px;
  }

  /* ---- Entry flow, Add Task dividers, and drop indicators ---- */

  .base-entry-flow {
    min-width: 0;
  }

  .base-divider-row {
    position: relative;
    display: grid;
    align-items: center;
    height: 28px;
    min-width: 0;
  }

  .base-divider-content {
    align-items: center;
    display: grid;
    grid-template-columns: minmax(14px, 1fr) auto minmax(14px, 1fr);
    height: 100%;
    min-width: 0;
  }

  .base-divider-line-button {
    align-items: center;
    display: flex;
    height: 12px;
    padding: 0 9px;
    border: 0;
    background: transparent;
    cursor: pointer;
    width: 100%;
  }

  .base-divider-line-button:first-child {
    padding-left: 0;
  }

  .base-divider-line-button:last-child {
    padding-right: 0;
  }

  .base-divider-line-button :global(.cthulhuUiSeparator) {
    transition: border-color var(--ui-animation-duration-standard) ease;
  }

  .base-divider-actions {
    align-items: center;
    display: inline-flex;
    gap: 2px;
    height: 100%;
    min-width: 0;
    opacity: 0;
    transition: opacity var(--ui-animation-duration-standard) ease;
  }

  .base-divider-action-button {
    align-items: center;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ui-muted-text);
    cursor: pointer;
    display: inline-flex;
    gap: 4px;
    height: 100%;
    transition: color var(--ui-animation-duration-standard) ease;
    white-space: nowrap;
  }

  /* The chevron opens the same menu as right-clicking, so it follows the add button's colors. */
  .base-divider-menu-button {
    align-items: center;
    border: 0;
    background: transparent;
    color: var(--ui-muted-text);
    cursor: pointer;
    display: inline-flex;
    height: 100%;
    padding: 0 4px;
    transition: color var(--ui-animation-duration-standard) ease;
  }

  /* An open menu keeps its divider revealed after the cursor moves into the menu. */
  .base-divider-row[data-revealed='true'] .base-divider-actions,
  .base-divider-row:hover .base-divider-actions,
  .base-divider-row:focus-within .base-divider-actions,
  .base-divider-content[data-menu-open='true'] .base-divider-actions {
    opacity: 1;
  }

  .base-divider-row:hover :is(.base-divider-action-button, .base-divider-menu-button),
  .base-divider-row:focus-within :is(.base-divider-action-button, .base-divider-menu-button),
  .base-divider-content[data-menu-open='true'] :is(.base-divider-action-button, .base-divider-menu-button) {
    color: var(--ui-accent-normal-text);
  }

  .base-divider-content[data-menu-open='true'] .base-divider-line-button :global(.cthulhuUiSeparator),
  .base-divider-content:has(
      .base-divider-line-button:hover,
      .base-divider-action-button:hover,
      .base-divider-menu-button:hover
    )
    .base-divider-line-button
    :global(.cthulhuUiSeparator),
  .base-divider-row:has(.base-divider-line-button:focus-visible, .base-divider-action-button:focus-visible)
    .base-divider-line-button
    :global(.cthulhuUiSeparator) {
    border-color: var(--ui-accent-normal-border);
  }

  /* Live MoveHereIndicator: 10px pill bars around a label at least 96px wide. */
  .base-move-here {
    align-items: center;
    display: grid;
    grid-template-columns: minmax(24px, 1fr) auto minmax(24px, 1fr);
    height: 100%;
    width: 100%;
  }

  .base-move-here[data-blocked='true'] {
    grid-template-columns: minmax(0, 1fr);
  }

  .base-move-here-bar {
    background: var(--ui-info-strong-border);
    border-radius: 999px;
    height: 10px;
  }

  .base-move-here[data-blocked='true'] .base-move-here-bar {
    background: var(--ui-muted-icon-glyph);
  }

  .base-move-here-label {
    align-items: center;
    color: var(--ui-normal-text);
    display: inline-flex;
    font-weight: var(--font-weight-semibold);
    height: 26px;
    justify-content: center;
    min-width: 96px;
    padding: 0 10px;
    white-space: nowrap;
  }

  .base-final-gap {
    position: relative;
    display: grid;
    align-items: center;
    height: 28px;
  }

  /* ---- Editor cards ---- */

  .base-editor-card {
    align-items: stretch;
    border: 1px solid var(--ui-neutral-muted-border);
    border-radius: var(--cthulhu-ui-radius-card);
    box-sizing: border-box;
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr);
    min-width: 0;
    overflow: hidden;
    transition: opacity var(--ui-animation-duration-fast) ease-out;
    width: 100%;
  }

  .base-editor-card[data-dragging='true'] {
    opacity: 0.72;
  }

  .base-editor-body {
    container-type: inline-size;
    align-content: start;
    background: var(--ui-card-normal-surface);
    display: grid;
    min-width: 0;
    position: relative;
    z-index: var(--z-raised);
  }

  .base-editor-rail {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 32px;
    height: 100%;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    background: var(--ui-card-normal-surface);
    border-right: 1px solid var(--ui-neutral-muted-border);
  }

  .base-prompt-rail :global(.cthulhuUiIconButton[data-size='sidebar-rail']) {
    position: relative;
    z-index: var(--z-raised);
    /* Transparent borders preserve both separator space and rail sizing. */
    border-bottom-color: transparent;
    transition:
      background-color var(--ui-animation-duration-standard) ease,
      border-color var(--ui-animation-duration-fast) ease-out,
      color var(--ui-animation-duration-standard) ease;
  }

  .base-prompt-rail :global(.base-rail-drag-button) {
    flex: 1 1 52px;
  }

  .base-prompt-rail:is(:hover, :focus-within) :global(.cthulhuUiIconButton[data-size='sidebar-rail']) {
    border-bottom-color: var(--ui-neutral-normal-border);
  }

  .base-category-rail :global(.cthulhuUiIconButton[data-size='sidebar-rail']) {
    border-bottom-color: transparent;
  }

  .base-category-rail :global(.base-rail-drag-button) {
    flex: 1 1 auto;
  }

  /* The violet wash sits behind the drag handle without intercepting input. */
  .base-rail-highlight {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: var(--ui-ghost-surface);
  }

  .base-rail-highlight[data-navigation-highlight='true'] {
    animation: base-rail-navigation-highlight 1000ms linear;
  }

  /* 50ms fade in, 500ms hold, then 450ms fade out. */
  @keyframes base-rail-navigation-highlight {
    0%,
    100% {
      background: var(--ui-ghost-surface);
    }
    5%,
    55% {
      background: var(--ui-accent-action-hover-fill);
    }
  }

  .base-prompt-title-area {
    height: 56px;
    align-items: center;
    display: grid;
    grid-template-columns: 2px minmax(0, 1fr) auto;
    min-width: 0;
  }

  /* An unset status leaves the accent transparent; status colors follow the edited color so a status wins. */
  .base-status-indicator {
    --base-status-indicator-color: transparent;
    align-self: stretch;
    background: var(--base-status-indicator-color);
  }

  .base-status-indicator[data-edited='true'] {
    --base-status-indicator-color: var(--ui-info-strong-border);
  }

  .base-status-indicator[data-status='InProgress'] {
    --base-status-indicator-color: var(--ui-warning-icon-glyph);
  }

  .base-status-indicator[data-status='Completed'] {
    --base-status-indicator-color: var(--ui-success-normal-text);
  }

  .base-status-indicator[data-status='Archived'] {
    --base-status-indicator-color: var(--ui-secondary-icon-glyph);
  }

  .base-prompt-title-main {
    align-items: center;
    display: grid;
    gap: 8px;
    grid-template-columns: 40px minmax(0, 1fr);
    min-width: 0;
    padding: 8px;
  }

  .base-title-copy {
    display: grid;
    gap: 4px;
    min-width: 0;
  }

  .base-title-field {
    position: relative;
    min-width: 0;
    height: 20px;
  }

  .base-title-input {
    position: relative;
    display: block;
    background: transparent;
    border: 0;
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
    height: 20px;
    min-width: 0;
    outline: none;
    padding: 0;
    width: 100%;
  }

  .base-title-input::placeholder {
    color: var(--ui-secondary-text);
  }

  .base-title-highlights {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    color: transparent;
    font-weight: var(--font-weight-semibold);
  }

  .base-title-mirror {
    position: relative;
    width: max-content;
    white-space: pre;
  }

  .base-title-match,
  .base-monaco-host :global(.base-editor-find-match) {
    background: var(--ui-search-match-fill);
  }

  .base-title-match[data-current='true'],
  .base-monaco-host :global(.base-editor-find-current) {
    background: var(--ui-search-current-fill);
  }

  /* Find-selected title text exposes the yellow mirror instead of the native selection tint. */
  .base-title-field:has(.base-title-match[data-current='true']) .base-title-input::selection {
    background-color: var(--ui-ghost-surface);
  }

  .base-metadata-row {
    align-items: center;
    color: var(--ui-muted-text);
    display: flex;
    flex-wrap: nowrap;
    gap: 8px;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
  }

  .base-metadata-note {
    color: var(--ui-normal-text);
  }

  .base-template-label {
    align-items: center;
    display: inline-flex;
    gap: 4px;
  }

  .base-template-label[data-template-state='not-selected'] {
    color: var(--ui-secondary-text);
  }

  .base-template-label[data-template-state='no-template'] {
    color: var(--ui-muted-text);
  }

  .base-template-label[data-template-state='selected'] {
    color: var(--ui-normal-text);
  }

  .base-prompt-actions {
    align-items: center;
    align-self: stretch;
    display: flex;
    gap: 12px;
    min-width: 0;
    padding-right: 12px;
  }

  /* Stretches to the row height so its separator spans the same height as the section separators. */
  .base-prompt-button-bar {
    align-items: center;
    align-self: stretch;
    display: flex;
    gap: 12px;
    min-width: 0;
  }

  .base-prompt-actions :global(.base-actions-separator.cthulhuUiSeparator) {
    --cthulhu-ui-separator-color: var(--ui-neutral-normal-border);
    align-self: stretch;
    flex: 0 0 1px;
    height: auto;
  }

  .base-status-control {
    align-items: center;
    display: inline-flex;
    flex: 0 0 auto;
  }

  /* The status menu is portalled out of the mockup, so its option icons use mockup-unique global classes. */
  :global(.base-status-option-icon-todo) {
    color: var(--ui-secondary-icon-glyph);
  }

  :global(.base-status-option-icon-in-progress) {
    color: var(--ui-warning-icon-glyph);
  }

  :global(.base-status-option-icon-completed) {
    color: var(--ui-success-normal-text);
  }

  .base-monaco-shell {
    background: var(--ui-editor-content-surface);
    box-sizing: border-box;
    min-width: 0;
  }

  .base-monaco-host {
    min-height: 0;
    min-width: 0;
    position: relative;
    width: 100%;
  }

  /* Narrow cards move the toolbar below the title, like the live compact title layout. */
  @container (width < 720px) {
    .base-prompt-title-area {
      height: 109px;
      grid-template-columns: 2px minmax(0, 1fr);
      grid-template-rows: 56px 53px;
    }

    .base-prompt-title-area > .base-status-indicator {
      grid-row: 1 / -1;
    }

    .base-prompt-title-main {
      grid-column: 2;
      grid-row: 1;
    }

    .base-prompt-actions {
      grid-column: 2;
      grid-row: 2;
      border-top: 1px solid var(--ui-neutral-normal-border);
      justify-content: space-between;
      padding-left: 16px;
    }

    .base-prompt-actions :global(.base-actions-separator.cthulhuUiSeparator) {
      display: none;
    }
  }

  /* ---- Attached notes ---- */

  /* Full-width row holding the expand toggle and the trailing Separate Note action. */
  .base-attached-note-header {
    align-items: center;
    background: var(--ui-card-normal-surface);
    display: flex;
    height: 36px;
    min-width: 0;
    padding-right: 12px;
    position: relative;
    transition: background-color var(--ui-animation-duration-standard) ease;
    width: 100%;
  }

  .base-attached-note-header:has(.base-attached-note-toggle:is(:hover, :focus-visible)) {
    background: var(--ui-neutral-subtle-action-hover-fill);
  }

  .base-attached-note-toggle {
    align-items: center;
    align-self: stretch;
    background: transparent;
    border: 0;
    color: var(--ui-muted-text);
    cursor: pointer;
    display: flex;
    flex: 1 1 auto;
    gap: 9px;
    min-width: 0;
    padding: 0 12px 0 21px;
    text-align: left;
  }

  .base-attached-note-copy {
    display: flex;
    align-items: baseline;
    gap: 12px;
    min-width: 0;
  }

  .base-attached-note-title {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  .base-attached-note-header[data-hidden='true'] .base-attached-note-title {
    color: var(--ui-secondary-text);
    font-weight: var(--font-weight-normal);
  }

  .base-attached-note-toggle:is(:hover, :focus-visible) :global(.base-attached-note-chevron),
  .base-attached-note-toggle:is(:hover, :focus-visible) .base-attached-note-title {
    color: var(--ui-normal-text);
  }

  .base-attached-note-toggle:is(:hover, :focus-visible) .base-attached-note-metadata {
    color: var(--ui-secondary-text);
  }

  .base-attached-note-metadata {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .base-attached-note-indicator {
    inset: 0 auto 0 0;
    position: absolute;
    width: 2px;
  }

  /* ---- Category cards ---- */

  .base-category-section {
    min-width: 0;
  }

  .base-category-card {
    border-color: var(--ui-neutral-normal-border);
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
    height: 58px;
  }

  .base-category-title-bar {
    align-items: center;
    box-sizing: border-box;
    display: grid;
    gap: 12px;
    grid-template-columns: minmax(0, 1fr) auto;
    height: 56px;
    min-width: 0;
    overflow: hidden;
    padding: 8px 16px;
    user-select: none;
  }

  .base-category-title-main {
    align-items: center;
    display: grid;
    gap: 10px;
    grid-template-columns: 30px 40px minmax(0, 1fr);
    min-width: 0;
  }

  .base-category-title-main :global(.base-category-chevron-toggle.cthulhuUiIconButton) {
    height: 30px;
    width: 30px;
  }

  .base-category-title-main :global(.base-category-chevron) {
    transform: rotate(0deg);
    transform-origin: center;
    transition: transform var(--ui-animation-duration-fast) ease-out;
  }

  .base-category-title-main :global(.base-category-chevron-toggle[aria-expanded='true'] .base-category-chevron) {
    transform: rotate(90deg);
  }

  .base-category-title-line {
    align-items: baseline;
    display: flex;
    gap: 7px;
    min-width: 0;
  }

  .base-category-title {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .base-category-children {
    border-left: 1px solid var(--ui-neutral-normal-border);
    border-right: 1px solid var(--ui-neutral-normal-border);
    box-sizing: border-box;
    min-width: 0;
    padding-inline: 11px; /* Include the 1px side border in the live 12px inset. */
  }

  .base-category-bottom-cap {
    border: 1px solid var(--ui-neutral-normal-border);
    border-radius: 0 0 8px 8px;
    border-top: 0;
    box-sizing: border-box;
    height: 8px;
    width: 100%;
  }

  .base-collapsed-summary {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 28px;
  }

  .base-collapsed-summary button {
    padding: 0;
    border: 0;
    background: var(--ui-ghost-surface);
    color: var(--ui-secondary-text);
    cursor: pointer;
  }

  .base-collapsed-summary button:hover {
    color: var(--ui-normal-text);
  }

  .base-empty {
    color: var(--ui-secondary-text);
    padding: 48px 0;
    text-align: center;
  }

  .base-empty p {
    margin: 0;
  }

  .base-empty .base-empty-detail {
    margin-top: 8px;
  }

  /* Live entry drag ghost: the dragged item's icon and title on a compact field surface. */
  .base-drag-ghost {
    position: fixed;
    z-index: var(--z-drag);
    pointer-events: none;
    display: flex;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    width: max-content;
    min-width: 120px;
    max-width: 400px;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--ui-neutral-muted-border);
    border-radius: var(--cthulhu-ui-radius-control);
    background: var(--ui-neutral-field-surface);
    color: var(--ui-normal-text);
  }

  .base-drag-ghost :global(svg) {
    flex: 0 0 auto;
    color: var(--ui-hoverable-icon-glyph);
  }

  .base-drag-ghost span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* ---- Find in Collection: an approximation of Monaco's find widget below the header bar ---- */

  .base-find-widget {
    position: absolute;
    top: 36px;
    right: 18px;
    z-index: 40;
    display: flex;
    align-items: center;
    width: 400px;
    max-width: calc(100% - 36px);
    height: 33px;
    padding: 0 4px 0 8px;
    box-sizing: border-box;
    background: var(--ui-card-solid-surface);
    color: var(--ui-normal-text);
    border: 1px solid var(--ui-neutral-normal-border);
    border-top: 0;
    border-radius: 0 0 4px 4px;
    box-shadow: 0 0 8px 2px var(--ui-card-normal-shadow);
  }

  .base-find-widget textarea {
    min-width: 0;
    flex: 1;
    height: 25px;
    resize: none;
    overflow: hidden;
    background: var(--ui-neutral-field-surface);
    color: var(--ui-normal-text);
    border: 1px solid var(--ui-neutral-normal-border);
    border-radius: 2px;
    padding: 2px 6px;
    font-family: inherit;
  }

  .base-find-widget textarea:focus-visible {
    outline: 1px solid var(--ui-info-strong-border);
    outline-offset: -1px;
  }

  .base-find-widget > span {
    min-width: 69px;
    margin-left: 3px;
    padding: 2px 0 0 2px;
  }

  .base-find-widget[data-no-results='true'] > span {
    color: var(--ui-danger-icon-glyph);
  }

  .base-find-button {
    box-sizing: content-box;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    padding: 3px;
    margin-left: 3px;
    border: 0;
    border-radius: 5px;
    color: inherit;
    background: var(--ui-ghost-surface);
  }

  .base-find-button:hover {
    background: var(--ui-neutral-action-hover-fill);
  }

  .base-find-button:disabled {
    opacity: 0.4;
    pointer-events: none;
  }

  /* ---- Dialog contents ---- */

  .base-name-dialog-fields {
    overflow: visible;
  }

  .base-management-markdown-editor {
    border-color: var(--ui-neutral-normal-border);
  }

  /* The workflow selector sizes to its layout instead of a minimum height. */
  :global(.base-template-dialog) {
    min-height: 0;
  }

  /* ---- Focus outlines ---- */

  /* Controls that fill clipped rows or the divider draw the shared focus outline inside, clear of their neighbors. */
  :is(
      .base-accordion-header,
      .base-tree-toggle-button,
      .base-tree-prompt-button,
      .base-divider-line-button,
      .base-divider-action-button,
      .base-attached-note-toggle
    ):focus-visible {
    outline-offset: -2px;
  }

  .base-tree-category-actions :global(.base-tree-action-button:focus-visible) {
    outline-offset: -2px;
  }
</style>

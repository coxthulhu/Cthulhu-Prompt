import { Archive, Check, CircleDashed, Clock, Play, type LucideIcon } from '@lucide/svelte'
import { PromptStatus } from '@shared/domain/prompt/Prompt'
import type { SimpleSelectorButtonItem } from '@renderer/common/cthulhu-ui/selectors/SimpleSelectorButton.svelte'

/** Optional quick transition rendered beside the status selector. */
type QuickStatusAction = {
  icon: LucideIcon
  label: string
  hoverVariant: 'neutral' | 'success'
  testId: string
  status: PromptStatus
}

/** Presentation and explicit quick actions for one registered workflow status. */
type PromptStatusItem = SimpleSelectorButtonItem & {
  id: PromptStatus
  omitFromMenu?: boolean
  forwardAction?: QuickStatusAction
  backwardAction?: QuickStatusAction
}

/** Completion action shared by the current Active statuses. */
const completeAction: QuickStatusAction = {
  icon: Check,
  label: 'Complete task',
  hoverVariant: 'success',
  testId: 'prompt-complete-button',
  status: PromptStatus.Completed
}

/** Editor metadata indexed by the shared status identities. */
const statusPresentation: Record<PromptStatus, PromptStatusItem> = {
  [PromptStatus.Todo]: {
    id: PromptStatus.Todo,
    forwardAction: completeAction,
    backwardAction: {
      icon: Clock,
      label: 'Move task to Backlog',
      hoverVariant: 'neutral',
      testId: 'prompt-backlog-button',
      status: PromptStatus.Backlog
    },
    label: 'Todo',
    selectedLabel: 'Todo',
    detail: 'Move back to active todo status',
    icon: CircleDashed,
    iconClass: 'prompt-editor-status-option-icon-todo',
    variant: 'todo',
    testId: 'prompt-status-option-todo'
  },
  [PromptStatus.InProgress]: {
    id: PromptStatus.InProgress,
    forwardAction: completeAction,
    backwardAction: {
      icon: CircleDashed,
      label: 'Set task to Todo',
      hoverVariant: 'neutral',
      testId: 'prompt-previous-status-button',
      status: PromptStatus.Todo
    },
    label: 'In Progress',
    detail: 'Mark this task as underway',
    icon: Play,
    iconClass: 'prompt-editor-status-option-icon-in-progress',
    tone: 'warning',
    variant: 'in-progress',
    testId: 'prompt-status-option-in-progress'
  },
  [PromptStatus.Backlog]: {
    id: PromptStatus.Backlog,
    forwardAction: {
      icon: CircleDashed,
      label: 'Set task to Todo',
      hoverVariant: 'neutral',
      testId: 'prompt-todo-button',
      status: PromptStatus.Todo
    },
    label: 'Backlog',
    detail: 'Save this task for future work',
    icon: Clock,
    iconClass: 'prompt-editor-status-option-icon-todo',
    variant: 'todo',
    testId: 'prompt-status-option-backlog'
  },
  [PromptStatus.Completed]: {
    id: PromptStatus.Completed,
    backwardAction: {
      icon: CircleDashed,
      label: 'Uncomplete task',
      hoverVariant: 'neutral',
      testId: 'prompt-uncomplete-button',
      status: PromptStatus.Todo
    },
    label: 'Complete',
    selectedLabel: 'Completed',
    detail: 'Move this task to completed',
    icon: Check,
    iconClass: 'prompt-editor-status-option-icon-completed',
    tone: 'success',
    variant: 'completed',
    testId: 'prompt-status-option-completed'
  },
  [PromptStatus.Archived]: {
    id: PromptStatus.Archived,
    omitFromMenu: true,
    label: 'Archived',
    detail: 'Archived tasks must be restored to another status',
    icon: Archive,
    variant: 'archived'
  }
}

/** Editor menu order is independent of the sidebar's status-folder order. */
export const promptStatusItems = Object.values(statusPresentation)

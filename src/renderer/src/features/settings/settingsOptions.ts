import { FlaskConical, ShieldCheck, TextCursorInput, Type } from '@lucide/svelte'
import { getRuntimeConfig } from '@renderer/app/runtimeConfig'
import type { NewPromptFocus, UpdateChannel } from '@shared/domain/settings/SystemSettings'

/** Version displayed on the About card and its sidebar summary. */
export const appVersionLabel = `v${getRuntimeConfig().appVersion}`

/** Available initial focus targets for newly created prompts and workflows. */
export const newPromptFocusItems = [
  {
    id: 'title',
    label: 'Title',
    detail: 'Start in the title field',
    icon: TextCursorInput,
    testId: 'new-prompt-focus-option-title'
  },
  {
    id: 'editor',
    label: 'Editor',
    detail: 'Start in the text editor',
    icon: Type,
    testId: 'new-prompt-focus-option-editor'
  }
]

/** Returns the same focus choice for the selector and its summary. */
export const getNewPromptFocusItem = (focus: NewPromptFocus) =>
  newPromptFocusItems.find((item) => item.id === focus)!

/** Release types the auto-updater can follow. */
export const updateChannelItems = [
  {
    id: 'stable',
    label: 'Stable',
    detail: 'Only receive stable releases',
    icon: ShieldCheck,
    testId: 'update-channel-option-stable'
  },
  {
    id: 'prerelease',
    label: 'Prerelease',
    detail: 'Also receive early releases before they become stable',
    icon: FlaskConical,
    testId: 'update-channel-option-prerelease'
  }
]

/** Returns the same update channel for the selector and its summary. */
export const getUpdateChannelItem = (channel: UpdateChannel) =>
  updateChannelItems.find((item) => item.id === channel)!

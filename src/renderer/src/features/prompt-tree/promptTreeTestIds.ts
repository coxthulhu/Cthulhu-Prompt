import type { PromptStatusFolderId } from '@shared/domain/prompt/Prompt'

/** Namespace identifying one prompt workflow, the status-free instruction set tree, or the settings tree. */
export type PromptTreeTestIdGroup = `${PromptStatusFolderId}` | 'instruction-set' | 'settings'

/** Minimal display identity used by category selectors. */
type PromptTreeCategoryIdentity = { displayName: string }

/** Produces the stable readable key used by category selectors. */
const getCategoryTestKey = (category: PromptTreeCategoryIdentity): string =>
  category.displayName.replace(/\s+/g, '')

/** Returns the settings-menu test ID for one category. */
export const categorySettingsTestId = (category: PromptTreeCategoryIdentity, group: PromptTreeTestIdGroup): string =>
  `prompt-tree-${group}-category-settings-menu-item-${getCategoryTestKey(category)}`

/** Returns the open-menu test ID for one category. */
export const categoryOpenMenuItemTestId = (category: PromptTreeCategoryIdentity, group: PromptTreeTestIdGroup): string =>
  `prompt-tree-${group}-category-open-menu-item-${getCategoryTestKey(category)}`

/** Returns the expansion-toggle test ID for one category. */
export const categoryToggleTestId = (category: PromptTreeCategoryIdentity, group: PromptTreeTestIdGroup): string =>
  `prompt-tree-${group}-category-toggle-button-${getCategoryTestKey(category)}`

/** Returns the add-to-top button test ID for one category. */
export const categoryAddToTopTestId = (category: PromptTreeCategoryIdentity, group: PromptTreeTestIdGroup): string =>
  `prompt-tree-${group}-category-add-to-top-button-${getCategoryTestKey(category)}`

/** Returns a prompt or instruction set row's group-qualified identity. */
export const collectionPromptTestId = (promptId: string, group: PromptTreeTestIdGroup): string => `prompt-tree-${group}-prompt-${promptId}`

/** Returns the creation button identity for an expanded empty category. */
export const categoryEmptyActionTestId = (category: PromptTreeCategoryIdentity, group: PromptTreeTestIdGroup): string =>
  `prompt-tree-${group}-category-empty-action-${getCategoryTestKey(category)}`

/** Returns a group-qualified prompt placement indicator. */
export const collectionPromptDropIndicatorTestId = (promptId: string, group: PromptTreeTestIdGroup): string =>
  `prompt-tree-${group}-drop-indicator-prompt-${promptId}`

/** Returns the reorder drop-indicator test ID for one category. */
export const categoryDropIndicatorTestId = (category: PromptTreeCategoryIdentity, group: PromptTreeTestIdGroup): string =>
  `prompt-tree-${group}-drop-indicator-category-${getCategoryTestKey(category)}`

/** Returns the bottom drop target in one tree namespace. */
export const promptTreeBottomSpacerDropTargetTestId = (group: PromptTreeTestIdGroup): string =>
  `prompt-tree-${group}-bottom-spacer-drop-target`

/** Returns the bottom drop indicator in one tree namespace. */
export const promptTreeBottomSpacerDropIndicatorTestId = (group: PromptTreeTestIdGroup): string =>
  `prompt-tree-${group}-bottom-spacer-drop-indicator`

import { rmSync } from 'node:fs'
import { collectionEntryRef } from '@shared/domain/OrderContainer'
import { PromptInstructionSetStatus } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { createStarterCollection, STARTER_COLLECTION_KINDS } from '@shared/domain/prompt-collection/PromptCollection'
import { emptyContents, listLibraryPaths, publishLibrary, saveLibraryOrder } from '../Persistence/sqlite/LibraryDatabase'
import { UserPersistenceDataAccess } from '../Persistence/sqlite/UserPersistenceDataAccess'
import type { UserPersistence } from '@shared/domain/user-persistence/UserPersistence'
import { SqliteDataAccess } from '../Persistence/sqlite/SqliteDataAccess'
import { randomUUID } from 'crypto'
import { parseMarkdownFrontmatter } from '../Persistence/MarkdownFrontmatter'
import { compactGuid } from '@shared/utilities/compactGuid'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { PromptStatus } from '@shared/domain/prompt/Prompt'
import { promptEntryRef, promptInstructionSetEntryRef } from '@shared/domain/OrderContainer'
import changelogRoutineSource from '../BundledPrompts/UpdateChangelog.md?raw'
import example1PromptSource from '../BundledPrompts/Example1.md?raw'
import example2PromptSource from '../BundledPrompts/Example2.md?raw'
import example3PromptSource from '../BundledPrompts/Example3.md?raw'
import exampleBugFixInstructionsSource from '../BundledPrompts/ExampleBugFixInstructions.md?raw'
import exampleFeatureInstructionsSource from '../BundledPrompts/ExampleFeatureInstructions.md?raw'
import exampleSimpleInstructionsSource from '../BundledPrompts/ExampleSimpleInstructions.md?raw'
import { createCollectionViewState, createLibraryTab } from '@shared/domain/ui-state/TabSession'
import { createDefaultLibraryUiState } from '@shared/domain/ui-state/UiState'
import { writeTabSession } from '../Persistence/sqlite/TabSessionPersistence'

// Ordered categories created with the bundled example prompts.
const BUNDLED_PROMPT_CATEGORY_DISPLAY_NAMES = [
  'Features & Improvements',
  'Bug Fixes'
] as const
type BundledInstructionSetKey = 'feature' | 'bugFix' | 'simple'
// Ordered bundled prompt sources used when initializing a library with examples.
const BUNDLED_PROMPT_SOURCES: Array<{
  source: string
  instructionSetKey?: BundledInstructionSetKey
}> = [
  { source: example1PromptSource, instructionSetKey: 'feature' },
  { source: example2PromptSource },
  { source: example3PromptSource, instructionSetKey: 'bugFix' }
]
// Ordered bundled instruction set sources used when initializing a library with examples.
const BUNDLED_INSTRUCTION_SET_SOURCES: Array<{
  key: BundledInstructionSetKey
  source: string
}> = [
  { key: 'simple', source: exampleSimpleInstructionsSource },
  { key: 'feature', source: exampleFeatureInstructionsSource },
  { key: 'bugFix', source: exampleBugFixInstructionsSource }
]

/** Allocates a domain identity shared by library content and local session state. */
const newId = (): string => compactGuid(randomUUID())

/** Seeds the project's starter collections, optional examples, and initial work tabs. */
export const createLibrary = (libraryName: string, examples: boolean, firstLaunch?: UserPersistence) => {
  /** Build the initial shared records together before publishing the file. */
  const source = emptyContents(newId(), libraryName)
  /** Give all bundled content the same creation and modification time. */
  const now = getCurrentIsoSecondTimestamp()
  /** Starter collections and tabs use the same order. */
  const collections = STARTER_COLLECTION_KINDS.map((kind) => createStarterCollection(newId(), kind))
  /** Each collection receives its own example content. */
  const [prompts, routines, instructionSets] = collections
  source.promptCollection = collections
  source.projects.push({ id: newId(), name: 'Default Project', folderName: 'DefaultProject',
    collectionEntries: collections.map((collection) => collectionEntryRef(collection.id)) })
  if (examples) {
    /** The bundled routine can be copied immediately without picking an instruction set. */
    const changelog = parseMarkdownFrontmatter(changelogRoutineSource)
    /** The prompt record and its position share this identity. */
    const routineId = newId()
    source.prompt.push({ id: routineId, title: changelog.data.title, fallbackTitle: '', promptText: changelog.content.trimEnd(),
      instructionSets: null, status: PromptInstructionSetStatus.Active, createdAt: now, modifiedAt: now })
    routines.statusFolders.active.categoryOrder.categories[0].entries.push(promptEntryRef(routineId))
    /** Resolve bundled instruction set keys to this library’s newly allocated IDs. */
    const instructionSetIds = new Map<BundledInstructionSetKey, string>()
    for (const bundled of BUNDLED_INSTRUCTION_SET_SOURCES) {
      /** Read the packaged example’s front matter and editor text. */
      const { data, content } = parseMarkdownFrontmatter(bundled.source)
      /** Stable identity used by the new instruction set and its prompt references. */
      const id = newId()
      instructionSetIds.set(bundled.key, id)
      source.promptInstructionSet.push({ id, title: data.title, fallbackTitle: '', instructionSetText: content.replace(/\r?\n$/, ''),
        status: PromptInstructionSetStatus.Active, createdAt: now, modifiedAt: now })
      instructionSets.statusFolders.active.categoryOrder.categories[0].entries.push(promptInstructionSetEntryRef(id))
    }
    for (const displayName of BUNDLED_PROMPT_CATEGORY_DISPLAY_NAMES) {
      /** Each example category is shared by Active and Backlog. */
      const id = newId()
      source.category.push({ id, displayName, shortDescription: null, initialPromptText: '' })
      for (const layout of [prompts.statusFolders.active, prompts.statusFolders.backlog]) {
        layout.categoryOrder.categories.push({ categoryId: id, entries: [] })
      }
    }
    for (const bundled of BUNDLED_PROMPT_SOURCES) {
      /** Read the packaged example’s front matter and editor text. */
      const { data, content } = parseMarkdownFrontmatter(bundled.source)
      /** Match the bundled category label to its new record. */
      const category = source.category.find((item) => item.displayName === data.category)!.id
      /** The prompt and its collection ordering entry share this ID. */
      const id = newId()
      source.prompt.push({ id, title: data.title, fallbackTitle: '', promptText: content.replace(/\r?\n$/, ''),
        category, status: PromptStatus.Todo, createdAt: now, modifiedAt: now,
        ...(bundled.instructionSetKey ? { instructionSets: [{ id: instructionSetIds.get(bundled.instructionSetKey)! }] } : {}) })
      prompts.statusFolders.active.categoryOrder.categories.find((group) => group.categoryId === category)!.entries.push(promptEntryRef(id))
    }
  }
  /** The initial tabs are private session state in the main database. */
  const tabs = collections.map(({ id }) => ({ ...createLibraryTab(newId()), collectionId: id,
    view: { ...createCollectionViewState(), contentOwnerId: id } }))
  /** Only initialize the session once the library can be opened. */
  const path = publishLibrary(source)
  try {
    SqliteDataAccess.runTransaction(() => {
      saveLibraryOrder(source)
      writeTabSession({ ...createDefaultLibraryUiState(source.id), tabs, selectedTabId: tabs[0].id })
      if (firstLaunch) UserPersistenceDataAccess.updateUserPersistence({ ...firstLaunch, lastLibraryPath: path })
    })
    return { success: true as const, path }
  } catch (error) {
    rmSync(path)
    throw error
  }
}

/** Seeds a fresh profile before the renderer restores its remembered library and tabs. */
export const createDefaultLibraryOnFirstLaunch = (): void => {
  /** A returning user may have explicitly closed their last library. */
  const preferences = UserPersistenceDataAccess.readUserPersistence()
  if (!preferences.hasShownWelcome && !preferences.lastLibraryPath && listLibraryPaths().length === 0) {
    createLibrary('Default Library', true, preferences)
  }
}

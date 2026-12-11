import { collectionEntryRef } from '@shared/domain/OrderContainer'
import { PromptWorkflowStatus } from '@shared/domain/prompt-workflow/PromptWorkflow'
import { createStarterCollection, STARTER_COLLECTION_KINDS } from '@shared/domain/prompt-collection/PromptCollection'
import { emptyContents, listLibraryPaths, publishInitializedLibrary } from '../Persistence/sqlite/LibraryDatabase'
import { USER_PERSISTENCE_ID } from '@shared/domain/user-persistence/UserPersistence'
import { planSetUserPersistenceDomainMutation } from '@shared/domain/user-persistence/UserPersistenceDomainMutations'
import { planInitializePublishedLibrary, planSeedLibrary } from '@shared/domain/library/LibraryDomainMutations'
import { runMainDomainMutation, withMainDomainMutation } from '../Mutations/DomainMutation'
import { data } from '../Data/Data'
import { createLibrarySeedDataset, createPublishedLibraryDataset } from '../Data/LibraryCreationData'
import { randomUUID } from 'crypto'
import { parseMarkdownFrontmatter } from '../Persistence/MarkdownFrontmatter'
import { compactGuid } from '@shared/utilities/compactGuid'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { PromptStatus } from '@shared/domain/prompt/Prompt'
import { promptEntryRef, promptWorkflowEntryRef } from '@shared/domain/OrderContainer'
import changelogRoutineSource from '../BundledPrompts/UpdateChangelog.md?raw'
import example1PromptSource from '../BundledPrompts/Example1.md?raw'
import example2PromptSource from '../BundledPrompts/Example2.md?raw'
import example3PromptSource from '../BundledPrompts/Example3.md?raw'
import exampleBugFixWorkflowSource from '../BundledPrompts/ExampleBugFixWorkflow.md?raw'
import exampleFeatureWorkflowSource from '../BundledPrompts/ExampleFeatureWorkflow.md?raw'
import exampleSimpleWorkflowSource from '../BundledPrompts/ExampleSimpleWorkflow.md?raw'
import { createCollectionViewState, createLibraryTab } from '@shared/domain/ui-state/TabSession'
import { createDefaultLibraryUiState } from '@shared/domain/ui-state/UiState'

// Ordered categories created with the bundled example prompts.
const BUNDLED_PROMPT_CATEGORY_DISPLAY_NAMES = [
  'Features & Improvements',
  'Bug Fixes'
] as const
type BundledWorkflowKey = 'feature' | 'bugFix' | 'simple'
// Ordered bundled prompt sources used when initializing a library with examples.
const BUNDLED_PROMPT_SOURCES: Array<{
  source: string
  workflowKey?: BundledWorkflowKey
}> = [
  { source: example1PromptSource, workflowKey: 'feature' },
  { source: example2PromptSource },
  { source: example3PromptSource, workflowKey: 'bugFix' }
]
// Ordered bundled workflow sources used when initializing a library with examples.
const BUNDLED_WORKFLOW_SOURCES: Array<{
  key: BundledWorkflowKey
  source: string
}> = [
  { key: 'simple', source: exampleSimpleWorkflowSource },
  { key: 'feature', source: exampleFeatureWorkflowSource },
  { key: 'bugFix', source: exampleBugFixWorkflowSource }
]

/** Allocates a domain identity shared by library content and local session state. */
const newId = (): string => compactGuid(randomUUID())

/** Seeds the project's starter collections, optional examples, and initial work tabs. */
export const createLibrary = (libraryName: string, examples: boolean) => {
  /** Build the initial shared records together before publishing the file. */
  const source = emptyContents(newId(), libraryName.trim())
  /** Give all bundled content the same creation and modification time. */
  const now = getCurrentIsoSecondTimestamp()
  /** Starter collections and tabs use the same order. */
  const collections = STARTER_COLLECTION_KINDS.map((kind) => createStarterCollection(newId(), kind))
  /** Each collection receives its own example content. */
  const [prompts, routines, workflows] = collections
  source.promptCollection = collections
  source.projects.push({ id: newId(), name: 'Default Project', folderName: 'DefaultProject',
    collectionEntries: collections.map((collection) => collectionEntryRef(collection.id)) })
  if (examples) {
    /** The bundled routine can be copied immediately without picking a workflow. */
    const changelog = parseMarkdownFrontmatter(changelogRoutineSource)
    /** The prompt record and its position share this identity. */
    const routineId = newId()
    source.prompt.push({ id: routineId, title: changelog.data.title, fallbackTitle: '', promptText: changelog.content.trimEnd(),
      workflows: null, status: PromptWorkflowStatus.Active, createdAt: now, modifiedAt: now })
    routines.statusFolders.active.categoryOrder.categories[0].entries.push(promptEntryRef(routineId))
    /** Resolve bundled workflow keys to this library’s newly allocated IDs. */
    const workflowIds = new Map<BundledWorkflowKey, string>()
    for (const bundled of BUNDLED_WORKFLOW_SOURCES) {
      /** Read the packaged example’s front matter and editor text. */
      const { data, content } = parseMarkdownFrontmatter(bundled.source)
      /** Stable identity used by the new workflow and its prompt references. */
      const id = newId()
      workflowIds.set(bundled.key, id)
      source.promptWorkflow.push({ id, title: data.title, fallbackTitle: '', workflowText: content.replace(/\r?\n$/, ''),
        status: PromptWorkflowStatus.Active, createdAt: now, modifiedAt: now })
      workflows.statusFolders.active.categoryOrder.categories[0].entries.push(promptWorkflowEntryRef(id))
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
        ...(bundled.workflowKey ? { workflows: [{ id: workflowIds.get(bundled.workflowKey)! }] } : {}) })
      prompts.statusFolders.active.categoryOrder.categories.find((group) => group.categoryId === category)!.entries.push(promptEntryRef(id))
    }
  }
  /** The initial tabs are private session state in the main database. */
  const tabs = collections.map(({ id }) => ({ ...createLibraryTab(newId()), collectionId: id,
    view: { ...createCollectionViewState(), contentOwnerId: id } }))
  return withMainDomainMutation(async (commit) => {
    /** Portable and private mutations refer to the same final path and project membership. */
    const libraryAt = (libraryPath: string) => ({
      id: source.id, libraryName: source.name, libraryPath, projects: source.projects, lastOpenedAt: null
    })
    // Both commits use scratch datasets. The new library enters the live stores only when the renderer opens it.
    /** Publish without changing the current Windows file attachment. */
    const path = await publishInitializedLibrary(source, async (libraryPath) => {
      /** The portable graph must commit before the temporary file becomes visible. */
      const seeded = await commit(planSeedLibrary, { library: libraryAt(libraryPath), records: source },
        { dataset: createLibrarySeedDataset() })
      if (!seeded.success) throw new Error(seeded.conflict ? 'Library changed during seeding' : seeded.error)
    }, async (libraryPath) => {
      /** Private order and both tab rows share a SQLite transaction. */
      const result = await commit(planInitializePublishedLibrary, {
        library: libraryAt(libraryPath),
        starterSession: { ...createDefaultLibraryUiState(source.id), tabs, selectedTabId: tabs[0].id }
      }, { dataset: createPublishedLibraryDataset() })
      if (!result.success) throw new Error(result.conflict ? 'Library state changed during creation' : result.error)
    })
    return { success: true as const, path }
  })
}

/** Seeds a fresh profile before the renderer restores its remembered library and tabs. */
export const createDefaultLibraryOnFirstLaunch = async (): Promise<void> => {
  await data.userPersistence.loadDataFromPersistence(USER_PERSISTENCE_ID, {})
  /** A returning user may have explicitly closed their last library. */
  const preferences = data.userPersistence.committedStore.getEntry(USER_PERSISTENCE_ID)!.committed
  if (preferences.hasShownWelcome || preferences.lastLibraryPath || listLibraryPaths().length > 0) return
  const { path } = await createLibrary('Default Library', true)
  /** The renderer's startup restore opens the remembered path. */
  const result = await runMainDomainMutation(planSetUserPersistenceDomainMutation, { ...preferences, lastLibraryPath: path })
  // A failure keeps the library, so the next launch lists it on Home instead of seeding another.
  if (!result.success) throw new Error(result.conflict ? 'Preferences changed during first launch' : result.error)
}

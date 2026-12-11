import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { produce, type Draft } from 'immer'
import {
  planPromptDelete,
  planPromptWorkflowDelete,
  type CreatePromptDomainCommand,
  type CreatePromptWorkflowDomainCommand
} from '@shared/domain/markdown-content/MarkdownContentDomainMutations'
import type { DomainPlanner } from '@shared/domain/DomainChanges'
import { type MarkdownContentPersisted } from '@shared/domain/markdown-content/MarkdownContent'
import { getCollectionContentKind, type PromptCollectionContentKind } from '@shared/domain/prompt-collection/PromptCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import {
  mutatePacedRendererDomainMutation,
  runImmediateRendererDomainMutation,
  type RendererMutationCollections
} from '@renderer/data/IpcFramework/RendererDomainMutation'

/** Entity-specific adapters used by shared renderer content mutations. */
export type MarkdownContentRendererMutationConfig<
  TPersisted extends MarkdownContentPersisted,
  TFull extends TPersisted,
  TCreateCommand,
  TUpdateCommand
> = {
  kind: PromptCollectionContentKind
  label: string
  channels: { create: string; update: string; delete: string }
  getFullPersisted: (contentId: string) => TPersisted | null
  createDomain: {
    plan: DomainPlanner<TCreateCommand>
    createCommand: (
      promptCollectionId: string,
      content: TFull,
      previousEntryId: string | null,
      categoryId: string | null
    ) => TCreateCommand
  }
  updateDomain: {
    plan: DomainPlanner<TUpdateCommand>
    createCommand: (content: TPersisted) => TUpdateCommand
  }
  insertClientStateOptimistically: (
    collections: RendererMutationCollections,
    contentId: string
  ) => void
  markClientStateEdited: (collections: RendererMutationCollections, contentId: string) => void
}

/** Creates category-aware prompt or workflow renderer mutations. */
export const createMarkdownContentRendererMutations = <
  TPersisted extends MarkdownContentPersisted,
  TFull extends TPersisted,
  TCreateCommand extends CreatePromptDomainCommand | CreatePromptWorkflowDomainCommand,
  TUpdateCommand
>(
  config: MarkdownContentRendererMutationConfig<
    TPersisted,
    TFull,
    TCreateCommand,
    TUpdateCommand
  >
) => {
  /** Delete planner selected by the renderer channel's configured markdown-content kind. */
  const deletePlanner = config.kind === 'prompt' ? planPromptDelete : planPromptWorkflowDelete
  /** Domain entity type selected by the configured content kind. */
  const entityType = config.kind === 'prompt' ? 'prompt' : 'promptWorkflow'

  /** Creates content at one exact position in Uncategorized or a category. */
  const create = async (
    promptCollectionId: string,
    content: TFull,
    previousEntryId: string | null,
    categoryId: string | null = null
  ): Promise<void> => {
    /** collection that owns the new content and category order. */
    const promptCollection = promptCollectionsCollection.get(promptCollectionId)
    if (!promptCollection || getCollectionContentKind(promptCollection.kind) !== config.kind) {
      throw new Error(`${config.label} collection not loaded`)
    }
    /** Shared content-creation command projected in both processes. */
    const command = config.createDomain.createCommand(
      promptCollectionId,
      content,
      previousEntryId,
      categoryId
    )
    await runImmediateRendererDomainMutation({
      mutation: { command, plan: config.createDomain.plan },
      ipc: { channel: config.channels.create },
      renderer: {
        mutate: ({ collections }) => {
          config.insertClientStateOptimistically(collections, content.id)
        }
      }
    })
  }

  /** Saves a title immediately using the same replacement command as the editor. */
  const rename = async (contentId: string, title: string): Promise<void> => {
    const content = config.getFullPersisted(contentId)
    if (!content) throw new Error(`${config.label} not loaded`)
    const command = config.updateDomain.createCommand({
      ...content,
      title,
      modifiedAt: getCurrentIsoSecondTimestamp()
    })
    await runImmediateRendererDomainMutation({
      mutation: { command, plan: config.updateDomain.plan },
      ipc: { channel: config.channels.update },
      renderer: {}
    })
  }

  /** Paced autosave options shared by prompts and workflows. */
  type PacedOptions = {
    contentId: string
    debounceMs: number
    mutateContent: (content: Draft<TPersisted>) => void
  }

  /** Persists one paced content update. */
  const mutatePacedAutosaveUpdate = ({
    contentId,
    debounceMs,
    mutateContent
  }: PacedOptions): void => {
    /** Current merged optimistic content used as the next replacement command base. */
    const content = config.getFullPersisted(contentId)
    if (!content) throw new Error(`${config.label} not loaded`)
    /** Complete desired persisted content after applying this edit. */
    const updatedContent = produce(content, mutateContent)
    mutatePacedRendererDomainMutation({
      mutation: {
        command: config.updateDomain.createCommand(updatedContent),
        plan: config.updateDomain.plan
      },
      ipc: { channel: config.channels.update },
      renderer: {
        mutate: ({ collections }) => config.markClientStateEdited(collections, contentId)
      },
      pacing: {
        target: { entityType, id: contentId },
        debounceMs
      }
    })
  }

  /** Deletes collection-owned content and removes it from category ordering. */
  const deleteContent = async (promptCollectionId: string, contentId: string): Promise<void> => {
    /** collection that owns the content. */
    const promptCollection = promptCollectionsCollection.get(promptCollectionId)
    /** Full persisted content selected for deletion. */
    const content = config.getFullPersisted(contentId)
    if (!promptCollection || getCollectionContentKind(promptCollection.kind) !== config.kind || !content) {
      throw new Error(`${config.label} not loaded`)
    }
    /** Library that owns the deleted content's collection. */
    const library = libraryCollection.toArray.find((candidate) =>
      getLibraryCollectionEntries(candidate).some((entry) => entry.id === promptCollectionId)
    )
    if (!library) throw new Error(`${config.label} library not loaded`)
    /** Shared deletion command projected by renderer and main process. */
    const command = { libraryId: library.id, promptCollectionId, contentId }
    await runImmediateRendererDomainMutation({
      mutation: {
        command,
        plan: deletePlanner
      },
      ipc: { channel: config.channels.delete },
      renderer: {
        mutate: ({ collections }) => {
          if (config.kind === 'prompt') {
            collections.promptClientState.delete(contentId)
          } else {
            collections.promptWorkflowClientState.delete(contentId)
          }
        }
      }
    })
  }

  return { create, rename, mutatePacedAutosaveUpdate, delete: deleteContent }
}

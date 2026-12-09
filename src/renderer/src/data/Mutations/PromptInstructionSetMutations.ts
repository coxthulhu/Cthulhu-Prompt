import {
  isPromptInstructionSetFull,
  type PromptInstructionSetFull,
  type PromptInstructionSetPersisted
} from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import {
  planCreatePromptInstructionSetDomainMutation,
  planPromptInstructionSetUpdate,
  type CreatePromptInstructionSetDomainCommand,
  type UpdatePromptInstructionSetDomainCommand
} from '@shared/domain/markdown-content/MarkdownContentDomainMutations'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'
import {
  markPromptInstructionSetClientStateEdited
} from '@renderer/data/Collections/PromptInstructionSetClientStateCollection'
import { createMarkdownContentRendererMutations } from './MarkdownContentMutations'

const toPersisted = (instructionSet: PromptInstructionSetFull): PromptInstructionSetPersisted => ({
  id: instructionSet.id,
  title: instructionSet.title,
  fallbackTitle: instructionSet.fallbackTitle,
  createdAt: instructionSet.createdAt,
  modifiedAt: instructionSet.modifiedAt,
  ...(instructionSet.category !== undefined ? { category: instructionSet.category } : {}),
  status: instructionSet.status,
  finalizedAt: instructionSet.finalizedAt,
  instructionSetText: instructionSet.instructionSetText
})

const mutations = createMarkdownContentRendererMutations<
  PromptInstructionSetPersisted,
  PromptInstructionSetFull,
  CreatePromptInstructionSetDomainCommand,
  UpdatePromptInstructionSetDomainCommand
>({
  kind: 'instructionSet',
  label: 'Instruction set',
  channels: {
    create: 'create-prompt-instruction-set',
    update: 'update-prompt-instruction-set',
    delete: 'delete-prompt-instruction-set'
  },
  getFullPersisted: (instructionSetId) => {
    const instructionSet = promptInstructionSetsCollection.get(instructionSetId)
    return instructionSet && isPromptInstructionSetFull(instructionSet) ? toPersisted(instructionSet) : null
  },
  createDomain: {
    plan: planCreatePromptInstructionSetDomainMutation,
    /** Builds the deterministic instruction-set-creation command sent through generic IPC. */
    createCommand: (promptCollectionId, instructionSet, previousEntryId, categoryId) => ({
      promptCollectionId,
      contentId: instructionSet.id,
      title: instructionSet.title,
      fallbackTitle: instructionSet.fallbackTitle,
      instructionSetText: instructionSet.instructionSetText,
      createdAt: getCurrentIsoSecondTimestamp(),
      categoryId,
      previousEntryId
    })
  },
  updateDomain: {
    plan: planPromptInstructionSetUpdate,
    /** Builds the complete editable instruction set replacement command. */
    createCommand: (instructionSet) => ({
      contentId: instructionSet.id,
      title: instructionSet.title,
      fallbackTitle: instructionSet.fallbackTitle,
      modifiedAt: instructionSet.modifiedAt,
      instructionSetText: instructionSet.instructionSetText
    })
  },
  insertClientStateOptimistically: (collections, instructionSetId) => {
    collections.promptInstructionSetClientState.insert(
      markPromptInstructionSetClientStateEdited({ id: instructionSetId, isEdited: false })
    )
  },
  markClientStateEdited: (collections, instructionSetId) => {
    collections.promptInstructionSetClientState.update(instructionSetId, (clientState) => {
      markPromptInstructionSetClientStateEdited(clientState)
    })
  }
})

export const createPromptInstructionSet = mutations.create
export const mutatePacedPromptInstructionSetAutosaveUpdate = (
  options: Omit<Parameters<typeof mutations.mutatePacedAutosaveUpdate>[0], 'contentId'> & {
    instructionSetId: string
  }
): void => {
  const { instructionSetId, ...mutationOptions } = options
  mutations.mutatePacedAutosaveUpdate({ contentId: instructionSetId, ...mutationOptions })
}
export const deletePromptInstructionSet = mutations.delete

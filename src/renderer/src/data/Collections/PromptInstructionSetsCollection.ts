import { createCollection } from '@tanstack/svelte-db'
import { isPromptInstructionSetFull, type PromptInstructionSet } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { revisionCollectionOptions } from './RevisionCollection'

export const promptInstructionSetsCollection = createCollection(
  revisionCollectionOptions<PromptInstructionSet>({
    id: 'prompt-instruction-sets',
    getKey: (instructionSet) => instructionSet.id,
    shouldAcceptEqualRevision: ({ currentRecord, nextRecord }) => {
      // Allow a collection load to replace an instruction set summary with its full record.
      return !isPromptInstructionSetFull(currentRecord) && isPromptInstructionSetFull(nextRecord)
    }
  })
)

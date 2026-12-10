import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { deletePrompt } from '@renderer/data/Mutations/PromptMutations'
import { deletePromptRuleset } from '@renderer/data/Mutations/PromptRulesetMutations'
import { deleteNote } from '@renderer/data/Mutations/NoteMutations'
import { notesCollection } from '@renderer/data/Collections/NotesCollection'
import { getPromptStatusLocation, setPromptLocation } from '@renderer/data/Mutations/PromptLocationMutations'
import type { PromptContentStatus } from '@shared/domain/prompt/Prompt'

/** Changes a prompt's, ruleset's, or standalone note's status through the shared location mutation used by both editor screens. */
export const setMarkdownContentStatus = (
  collectionId: string,
  promptId: string,
  status: PromptContentStatus
): void => {
  void runIpcBestEffort(() =>
    setPromptLocation(collectionId, promptId, getPromptStatusLocation(collectionId, promptId, status))
  )
}

/** Permanently deletes a standalone note, or a prompt or ruleset according to its collection's content kind. */
export const deleteMarkdownContent = (collectionId: string, promptId: string): void => {
  /** Collection kind selects the prompt or ruleset mutation. */
  const kind = promptCollectionsCollection.get(collectionId)!.kind
  void runIpcBestEffort(() =>
    notesCollection.has(promptId)
      ? deleteNote(promptId)
      : kind === 'ruleset' ? deletePromptRuleset(collectionId, promptId) : deletePrompt(collectionId, promptId)
  )
}

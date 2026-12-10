import {
  isPromptRulesetFull,
  type PromptRulesetFull,
  type PromptRulesetPersisted
} from '@shared/domain/prompt-ruleset/PromptRuleset'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import {
  planCreatePromptRulesetDomainMutation,
  planPromptRulesetUpdate,
  type CreatePromptRulesetDomainCommand,
  type UpdatePromptRulesetDomainCommand
} from '@shared/domain/markdown-content/MarkdownContentDomainMutations'
import { promptRulesetsCollection } from '@renderer/data/Collections/PromptRulesetsCollection'
import {
  markPromptRulesetClientStateEdited
} from '@renderer/data/Collections/PromptRulesetClientStateCollection'
import { createMarkdownContentRendererMutations } from './MarkdownContentMutations'

const toPersisted = (ruleset: PromptRulesetFull): PromptRulesetPersisted => ({
  id: ruleset.id,
  title: ruleset.title,
  fallbackTitle: ruleset.fallbackTitle,
  createdAt: ruleset.createdAt,
  modifiedAt: ruleset.modifiedAt,
  ...(ruleset.category !== undefined ? { category: ruleset.category } : {}),
  status: ruleset.status,
  finalizedAt: ruleset.finalizedAt,
  rulesetText: ruleset.rulesetText
})

const mutations = createMarkdownContentRendererMutations<
  PromptRulesetPersisted,
  PromptRulesetFull,
  CreatePromptRulesetDomainCommand,
  UpdatePromptRulesetDomainCommand
>({
  kind: 'ruleset',
  label: 'Ruleset',
  channels: {
    create: 'create-prompt-ruleset',
    update: 'update-prompt-ruleset',
    delete: 'delete-prompt-ruleset'
  },
  getFullPersisted: (rulesetId) => {
    const ruleset = promptRulesetsCollection.get(rulesetId)
    return ruleset && isPromptRulesetFull(ruleset) ? toPersisted(ruleset) : null
  },
  createDomain: {
    plan: planCreatePromptRulesetDomainMutation,
    /** Builds the deterministic ruleset-creation command sent through generic IPC. */
    createCommand: (promptCollectionId, ruleset, previousEntryId, categoryId) => ({
      promptCollectionId,
      contentId: ruleset.id,
      title: ruleset.title,
      fallbackTitle: ruleset.fallbackTitle,
      rulesetText: ruleset.rulesetText,
      createdAt: getCurrentIsoSecondTimestamp(),
      categoryId,
      previousEntryId
    })
  },
  updateDomain: {
    plan: planPromptRulesetUpdate,
    /** Builds the complete editable ruleset replacement command. */
    createCommand: (ruleset) => ({
      contentId: ruleset.id,
      title: ruleset.title,
      fallbackTitle: ruleset.fallbackTitle,
      modifiedAt: ruleset.modifiedAt,
      rulesetText: ruleset.rulesetText
    })
  },
  insertClientStateOptimistically: (collections, rulesetId) => {
    collections.promptRulesetClientState.insert(
      markPromptRulesetClientStateEdited({ id: rulesetId, isEdited: false })
    )
  },
  markClientStateEdited: (collections, rulesetId) => {
    collections.promptRulesetClientState.update(rulesetId, (clientState) => {
      markPromptRulesetClientStateEdited(clientState)
    })
  }
})

export const createPromptRuleset = mutations.create
export const renamePromptRuleset = mutations.rename
export const mutatePacedPromptRulesetAutosaveUpdate = (
  options: Omit<Parameters<typeof mutations.mutatePacedAutosaveUpdate>[0], 'contentId'> & {
    rulesetId: string
  }
): void => {
  const { rulesetId, ...mutationOptions } = options
  mutations.mutatePacedAutosaveUpdate({ contentId: rulesetId, ...mutationOptions })
}
export const deletePromptRuleset = mutations.delete

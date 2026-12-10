import { contentPersistence } from '../Persistence/sqlite/LibraryDatabase'
import { createRevisionData } from './RevisionDataFactory'

const emitCommittedRevisionChanged = (_id: string): void => {
  // TODO: Emit committed ruleset update events.
}

export const promptRulesetData = createRevisionData({
  persistence: contentPersistence('promptRuleset'),
  emitCommittedRevisionChanged
})

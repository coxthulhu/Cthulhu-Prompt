import { contentPersistence } from '../Persistence/sqlite/LibraryDatabase'
import { createRevisionData } from './RevisionDataFactory'

export const promptRulesetData = createRevisionData({
  persistence: contentPersistence('promptRuleset')
})

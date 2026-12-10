import { contentPersistence } from '../Persistence/sqlite/LibraryDatabase'
import { createRevisionData } from './RevisionDataFactory'

export const promptCollectionData = createRevisionData({
  persistence: contentPersistence('promptCollection')
})

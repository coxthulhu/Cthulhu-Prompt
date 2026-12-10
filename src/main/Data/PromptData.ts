import { contentPersistence } from '../Persistence/sqlite/LibraryDatabase'
import { createRevisionData } from './RevisionDataFactory'

export const promptData = createRevisionData({
  persistence: contentPersistence('prompt')
})

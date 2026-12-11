import { contentPersistence } from '../Persistence/sqlite/LibraryDatabase'
import { createRevisionData } from './RevisionDataFactory'

export const promptWorkflowData = createRevisionData({
  persistence: contentPersistence('promptWorkflow')
})

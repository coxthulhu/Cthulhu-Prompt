import { contentPersistence } from '../Persistence/sqlite/LibraryDatabase'
import { createRevisionData } from './RevisionDataFactory'

const emitCommittedRevisionChanged = (_id: string): void => {
  // TODO: Emit committed prompt update events.
}

export const promptData = createRevisionData({
  persistence: contentPersistence('prompt'),
  emitCommittedRevisionChanged
})

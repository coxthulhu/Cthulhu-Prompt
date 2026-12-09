import { contentPersistence } from '../Persistence/sqlite/LibraryDatabase'
import { createRevisionData } from './RevisionDataFactory'

const emitCommittedRevisionChanged = (_id: string): void => {
  // TODO: Emit committed instruction set update events.
}

export const promptInstructionSetData = createRevisionData({
  persistence: contentPersistence('promptInstructionSet'),
  emitCommittedRevisionChanged
})

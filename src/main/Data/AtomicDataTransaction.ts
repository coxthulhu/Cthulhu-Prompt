import type { DomainDataset, DomainDatasetEntry } from './DomainDataset'
import type { DomainTransitionProjection } from './DomainTransitions'
import { enqueueGlobalMutation } from './GlobalMutationQueue'
import { SqliteDataAccess } from '../Persistence/sqlite/SqliteDataAccess'

/** Commits every projected change across the attached databases before publishing revisions to the dataset's stores. */
export const runAtomicDomainTransitionTransaction = async (
  dataset: DomainDataset, projection: DomainTransitionProjection, options: { mode?: 'queued' | 'immediate' } = {}
): Promise<{ status: 'success' | 'conflict' }> => {
  /** SQLite commands are synchronous, including rollback if any entity fails. */
  const commit = (): { status: 'success' | 'conflict' } => {
    /** The planner supplies the complete ordered batch. */
    const changes = projection.transitions
    for (const { entityType, id, before, after, expectedRevision } of changes) {
      /** Check revisions against the last committed state before writing. */
      const entry = dataset[entityType].committedStore.getEntry(id)
      if (!entry && !before && !after && dataset[entityType].targetPolicy === 'deleteIfPresent') continue
      if (Boolean(entry) !== Boolean(before) || (expectedRevision !== undefined && expectedRevision !== (entry?.revision ?? 0))) {
        return { status: 'conflict' }
      }
    }
    SqliteDataAccess.runTransaction(() => {
      for (const { entityType, id, before, after } of changes) {
        /** The entity owns its SQLite write on the shared transaction. */
        const store = dataset[entityType] as DomainDatasetEntry<any>
        store.persistence.command(id, {
          before: before && { data: before.data, persistenceFields: {} },
          after: after && { data: after.data, persistenceFields: {} }
        })
      }
    })
    for (const { entityType, id, after, before } of changes) {
      /** Publish the new revision only after SQLite commits the entire batch. */
      const store = dataset[entityType] as DomainDatasetEntry<any>
      if (after) {
        if (!before) store.committedStore.setFromDisk(id, after.data, {})
        store.committedStore.commitAfterWrite(id, after.data)
      } else store.committedStore.remove(id)
    }
    return { status: 'success' }
  }
  return options.mode === 'immediate' ? commit() : enqueueGlobalMutation(async () => commit())
}

import type { AuthoritativeSnapshot } from '@shared/ipc/AuthoritativeSnapshot'
import type { DomainTarget } from '@shared/domain/DomainChanges'
import { data } from '../Data/Data'
import type { DomainDataset } from '../Data/DomainDataset'
import {
  buildNoteSnapshot,
  buildCategorySnapshot,
  buildPromptCollectionSnapshot,
  buildPromptSnapshot,
  buildPromptWorkflowSnapshot,
  buildLibrarySnapshot
} from '../Data/DataSnapshotHelpers'

/** Builds a present or deleted authoritative snapshot for one entity target in a dataset. */
const buildMainAuthoritativeSnapshot = (dataset: DomainDataset, target: DomainTarget): AuthoritativeSnapshot => {
  /** Deleted records carry their final revision so delayed updates cannot resurrect them. */
  const { entityType, id } = target
  /** This store owns the revision history, including tombstones. */
  const store = dataset[entityType].committedStore
  /** A projection can include an optional deletion for an absent row. */
  const entry = store.getEntry(id)
  if (!entry) return { entityType, id, revision: store.getRevision(id), deleted: true } as AuthoritativeSnapshot
  switch (entityType) {
    case 'library':
      return { entityType, ...buildLibrarySnapshot(dataset.library.committedStore.getEntry(id)!) }
    case 'promptCollection':
      return { entityType, ...buildPromptCollectionSnapshot(dataset.promptCollection.committedStore.getEntry(id)!) }
    case 'category':
      return { entityType, ...buildCategorySnapshot(dataset.category.committedStore.getEntry(id)!) }
    case 'note':
      return { entityType, ...buildNoteSnapshot(dataset.note.committedStore.getEntry(id)!) }
    case 'prompt':
      return { entityType, ...buildPromptSnapshot(dataset.prompt.committedStore.getEntry(id)!) }
    case 'promptWorkflow':
      return { entityType, ...buildPromptWorkflowSnapshot(dataset.promptWorkflow.committedStore.getEntry(id)!) }
    default:
      return { entityType, id, revision: entry.revision, data: entry.committed } as AuthoritativeSnapshot
  }
}

/** Builds authoritative snapshots for a complete target set in target order, from the live dataset by default. */
export const buildMainAuthoritativeSnapshots = (
  targets: readonly DomainTarget[],
  dataset: DomainDataset = data
): AuthoritativeSnapshot[] => targets.map((target) => buildMainAuthoritativeSnapshot(dataset, target))

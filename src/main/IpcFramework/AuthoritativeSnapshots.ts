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
  switch (target.entityType) {
    case 'systemSettings': {
      /** Current system-settings entry selected by its singleton target ID. */
      const entry = dataset.systemSettings.committedStore.getEntry(target.id)
      return entry
        ? {
            entityType: 'systemSettings',
            id: target.id,
            revision: entry.revision,
            data: entry.committed
          }
        : { entityType: 'systemSettings', id: target.id, deleted: true }
    }
    case 'library': {
      /** Current library entry used by the established snapshot normalizer. */
      const entry = dataset.library.committedStore.getEntry(target.id)
      return entry
        ? { entityType: 'library', ...buildLibrarySnapshot(entry) }
        : { entityType: 'library', id: target.id, deleted: true }
    }
    case 'promptCollection': {
      /** Current prompt-collection entry used by the established graph filter. */
      const entry = dataset.promptCollection.committedStore.getEntry(target.id)
      return entry
        ? { entityType: 'promptCollection', ...buildPromptCollectionSnapshot(entry) }
        : { entityType: 'promptCollection', id: target.id, deleted: true }
    }
    case 'category': {
      /** Current category entry selected for generic reconciliation. */
      const entry = dataset.category.committedStore.getEntry(target.id)
      return entry
        ? { entityType: 'category', ...buildCategorySnapshot(entry) }
        : { entityType: 'category', id: target.id, deleted: true }
    }
    case 'note': {
      /** Note snapshot retains its independent modified time. */
      const entry = dataset.note.committedStore.getEntry(target.id)
      return entry ? { entityType: 'note', ...buildNoteSnapshot(entry) }
        : { entityType: 'note', id: target.id, deleted: true }
    }
    case 'prompt': {
      /** Current prompt entry used by the established modified-time snapshot adapter. */
      const entry = dataset.prompt.committedStore.getEntry(target.id)
      return entry
        ? { entityType: 'prompt', ...buildPromptSnapshot(entry) }
        : { entityType: 'prompt', id: target.id, deleted: true }
    }
    case 'promptWorkflow': {
      /** Current workflow entry used by the established modified-time snapshot adapter. */
      const entry = dataset.promptWorkflow.committedStore.getEntry(target.id)
      return entry
        ? { entityType: 'promptWorkflow', ...buildPromptWorkflowSnapshot(entry) }
        : { entityType: 'promptWorkflow', id: target.id, deleted: true }
    }
    case 'userPersistence':
    case 'attachedNoteUiState':
    case 'libraryUiState': {
      /** Current SQLite-backed entry selected by its authoritative target ID. */
      const entry = dataset[target.entityType].committedStore.getEntry(target.id)
      return entry
        ? ({ entityType: target.entityType, id: target.id, revision: entry.revision, data: entry.committed } as AuthoritativeSnapshot)
        : ({ entityType: target.entityType, id: target.id, deleted: true } as AuthoritativeSnapshot)
    }
  }
}

/** Builds authoritative snapshots for a complete target set in target order, from the live dataset by default. */
export const buildMainAuthoritativeSnapshots = (
  targets: readonly DomainTarget[],
  dataset: DomainDataset = data
): AuthoritativeSnapshot[] => targets.map((target) => buildMainAuthoritativeSnapshot(dataset, target))

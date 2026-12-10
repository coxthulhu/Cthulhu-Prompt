import type { DomainEntityMap, DomainEntityType, DomainTargetPolicy } from '@shared/domain/DomainChanges'
import type { SqlitePersistenceCommand } from '../Persistence/PersistenceTypes'
import { createCommittedStore, type CommittedStore } from './CommittedStore'
import { data } from './Data'

/** Committed records, storage command and missing-target policy one commit uses for an entity type. */
export type DomainDatasetEntry<TData> = {
  committedStore: CommittedStore<TData, Record<string, never>>
  persistence: SqlitePersistenceCommand<TData, Record<string, never>>
  targetPolicy: DomainTargetPolicy
}

/** Entity stores a commit plans against, writes through and publishes revisions to. The live dataset is `data`. */
export type DomainDataset = { [TEntityType in DomainEntityType]: DomainDatasetEntry<DomainEntityMap[TEntityType]> }

/** Storage commands for the entity types a scratch dataset accepts. */
type ScratchDatasetCommands = {
  [TEntityType in DomainEntityType]?: SqlitePersistenceCommand<DomainEntityMap[TEntityType], Record<string, never>>
}

/** Builds empty stores for records that must stay out of the live dataset. Entity types without a command reject writes. */
export const createScratchDataset = (commands: ScratchDatasetCommands): DomainDataset => {
  /** One empty store that keeps the live collection's missing-target policy. */
  const createEntry = (entityType: DomainEntityType) => ({
    committedStore: createCommittedStore(),
    persistence: commands[entityType] ?? {
      command: () => { throw new Error(`${entityType} is not part of this dataset`) }
    },
    targetPolicy: data[entityType].targetPolicy
  })
  return Object.fromEntries(
    (Object.keys(data) as DomainEntityType[]).map((entityType) => [entityType, createEntry(entityType)])
  ) as DomainDataset
}

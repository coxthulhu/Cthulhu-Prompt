---
name: tanstack-db-query
description: |
  Cthulhu Prompt renderer IPC load and authoritative reconciliation patterns. Use when adding or changing functions under data/Queries, loading revision envelopes through preload APIs, normalizing prompt representations, hydrating client state, pruning removed entities, or coordinating startup and collection-level loading state.
---

# IPC Loads and Reconciliation

In this repository, a “query” is a preload-backed renderer-to-main IPC load followed by authoritative collection reconciliation. Do not use QueryCollection, TanStack Query, `queryFn`, query keys, refetch utilities, or REST calls for existing data flows.

## Load Through Preload IPC

Put renderer load functions under `src/renderer/src/data/Queries` and use the shared request/result types:

```ts
export const loadPromptCollectionInitial = async (
  libraryId: string,
  promptCollectionId: string
): Promise<void> => {
  const result = await runLoad(() =>
    ipcInvokeWithPayload<LoadPromptCollectionInitialResult, LoadPromptCollectionInitialPayload>(
      'load-prompt-collection-initial',
      { libraryId, promptCollectionId }
    )
  )

  // Normalize, reconcile authoritative collections, and hydrate client state.
}
```

Use `ipcInvoke` for channels without a request payload and `ipcInvokeWithPayload` for payloads described by shared TypeScript types. Both go through the preload-backed renderer API. Their caller-supplied generics do not create a central compile-time channel map. For payload-bearing channels, runtime safety comes from the matching parser in `src/main/IpcFramework/IpcValidation.ts`. The current no-payload system-settings and user-persistence startup query handlers do not parse the request/client context; follow their handler pattern unless the task explicitly adds validation for no-payload contexts. Never call Electron or filesystem APIs directly from a query module.

Wrap loads with `runLoad` so unsuccessful `IpcResult` values become thrown errors handled by the owning startup or feature flow.

## Apply Revision Envelopes

Responses contain authoritative revision envelopes. Apply them with revision collection utilities:

```ts
libraryCollection.utils.upsertAuthoritative(result.library)
promptCollectionsCollection.utils.upsertManyAuthoritative(result.promptCollections)
promptsCollection.utils.upsertManyAuthoritative(promptSnapshots)
```

Do not unwrap an envelope and call ordinary collection `insert` or `update`; that would bypass revision ordering and optimistic reconciliation.

The revision adapter ignores stale snapshots. Prompt loads additionally allow a full prompt to replace a summary prompt at the same revision.

## Normalize Representations

Normalize IPC data before authoritative insertion when the shared domain has distinct renderer representations:

- Use `createPromptSummary` for library-level prompt lists.
- Use `createPromptFull` for prompt-collection initial loads and mutation responses.
- Use the equivalent prompt-template constructor when loading template summaries.
- Serialize full prompt data with the established persisted conversion before mutation IPC.

Keep normalization in query or mutation boundary code, not in components.

## Hydrate Client State

After applying authoritative snapshots, call the appropriate `data/UiState` upsert functions to hydrate or reconcile renderer client state. Preserve session-only fields according to the closest helper.

Examples include:

- prompt and template edit markers
- prompt-collection load markers
- system-settings form inputs

Do not construct duplicate client-state shapes in query modules or components.

## Prune Removed Entities

For graph or subset reloads:

1. Capture IDs reachable from the previous authoritative state.
2. Apply all newer response snapshots.
3. Compute IDs absent from the reconciled response graph.
4. Delete those IDs through authoritative bulk delete utilities.
5. Delete matching client state.

Reconcile only the entities owned by the load contract. For example, the current prompt-collection initial load prunes removed prompts and prompt client state, while other associated collections have their own lifecycle. Do not infer cross-entity deletes that the response does not establish.

Within the open library, preserve revisions and prune only records the load proves absent. On close or switch, `closeLibrary` waits for pending writes and calls `clearLibraryData` to clear library records, deletion revisions, client state and caches together. Keep application settings, shared preferences and window layout across library switches.

## Main-Process Companion Work

When adding a new loadable entity, inspect and update the applicable main-process pieces:

- persistence and its `RevisionData`/committed-store definition, including a SQLite migration when required
- load code that places persisted data in the committed store before building revision snapshots
- exact-shape query request parsers in `IpcFramework/IpcValidation.ts` for payload-bearing channels
- a query handler that consumes the validated request, or the established direct handler pattern for a no-payload startup query
- handler setup registration in `NormalStartup.ts`

The committed store owns the authoritative in-memory revision used by query snapshots and domain mutations, regardless of whether persistence is file-backed or SQLite-backed. Do not add a parallel entry to `Registries/Revisions.ts`.

For mutation command/parser/planner registration, target/revision conflicts, atomic persistence, and generic snapshots, use the mutation skill rather than adding mutation-specific query reconciliation.

## Loading Boundaries

- Subscribe to committed snapshots before startup queries in `main.ts`. Load system settings, shared preferences and the requesting window's layout before the first Svelte mount.
- Main resolves private session ownership with `windowIdFor(event.sender)`. Joining the open library reuses its live revisions. Return only the requesting window's membership and tabs alongside the library's shared reopening locations.
- Load full prompt-collection data on navigation, while library loads retain prompt summaries.
- Track active request IDs and feature loading/error state in the owning Svelte component or controller.
- Do not rely on revision collection `isReady()` or live-query `isLoading` for IPC requests made outside collection sync.

## Testing

Test normalization, stale/equal/new revision behavior, pruning, client-state preservation, failed `IpcResult` handling, and overlapping load ordering when those paths change.

const libraryPathById = new Map<string, string>()
const promptCollectionLocationById = new Map<
  string,
  {
    libraryId: string
    libraryPath: string
    folderName: string
  }
>()
const promptCollectionIdsByLibraryId = new Map<string, Set<string>>()
const promptLocationById = new Map<
  string,
  {
    libraryId: string
    libraryPath: string
    folderName: string
    promptCollectionId: string
  }
>()
const promptIdsByLibraryId = new Map<string, Set<string>>()
const promptIdsByPromptCollectionId = new Map<string, Set<string>>()

const clearPromptMappingsForPromptCollection = (promptCollectionId: string): void => {
  const promptIds = promptIdsByPromptCollectionId.get(promptCollectionId)

  if (!promptIds) {
    return
  }

  for (const promptId of promptIds) {
    const location = promptLocationById.get(promptId)

    if (location) {
      const libraryPromptIds = promptIdsByLibraryId.get(location.libraryId)
      libraryPromptIds?.delete(promptId)

      if (libraryPromptIds && libraryPromptIds.size === 0) {
        promptIdsByLibraryId.delete(location.libraryId)
      }
    }

    promptLocationById.delete(promptId)
  }

  promptIdsByPromptCollectionId.delete(promptCollectionId)
}

export const registerLibrary = (libraryId: string, libraryPath: string): void => {
  libraryPathById.set(libraryId, libraryPath)
}

export const registerPromptCollection = (
  libraryId: string,
  libraryPath: string,
  promptCollection: { id: string; folderName: string }
): void => {
  const existingLocation = promptCollectionLocationById.get(promptCollection.id)

  if (existingLocation && existingLocation.libraryId !== libraryId) {
    const previousLibraryPromptCollectionIds = promptCollectionIdsByLibraryId.get(
      existingLocation.libraryId
    )
    previousLibraryPromptCollectionIds?.delete(promptCollection.id)

    if (previousLibraryPromptCollectionIds && previousLibraryPromptCollectionIds.size === 0) {
      promptCollectionIdsByLibraryId.delete(existingLocation.libraryId)
    }

    clearPromptMappingsForPromptCollection(promptCollection.id)
  }

  promptCollectionLocationById.set(promptCollection.id, {
    libraryId,
    libraryPath,
    folderName: promptCollection.folderName
  })

  let libraryPromptCollectionIds = promptCollectionIdsByLibraryId.get(libraryId)

  if (!libraryPromptCollectionIds) {
    libraryPromptCollectionIds = new Set<string>()
    promptCollectionIdsByLibraryId.set(libraryId, libraryPromptCollectionIds)
  }

  libraryPromptCollectionIds.add(promptCollection.id)
}

export const registerPromptCollections = (
  libraryId: string,
  libraryPath: string,
  promptCollections: Array<{ id: string; folderName: string }>
): void => {
  const existingPromptCollectionIds = promptCollectionIdsByLibraryId.get(libraryId)

  if (existingPromptCollectionIds) {
    for (const promptCollectionId of existingPromptCollectionIds) {
      promptCollectionLocationById.delete(promptCollectionId)
      clearPromptMappingsForPromptCollection(promptCollectionId)
    }
  }

  const nextPromptCollectionIds = new Set<string>()

  for (const promptCollection of promptCollections) {
    promptCollectionLocationById.set(promptCollection.id, {
      libraryId,
      libraryPath,
      folderName: promptCollection.folderName
    })
    nextPromptCollectionIds.add(promptCollection.id)
  }

  promptCollectionIdsByLibraryId.set(libraryId, nextPromptCollectionIds)
}

export const getPromptCollectionIds = (libraryId: string): string[] => {
  return Array.from(promptCollectionIdsByLibraryId.get(libraryId) ?? [])
}

export const registerPrompts = (
  libraryId: string,
  libraryPath: string,
  promptCollectionId: string,
  folderName: string,
  promptIds: string[]
): void => {
  clearPromptMappingsForPromptCollection(promptCollectionId)

  const nextPromptIds = new Set<string>()
  let libraryPromptIds = promptIdsByLibraryId.get(libraryId)

  if (!libraryPromptIds) {
    libraryPromptIds = new Set<string>()
    promptIdsByLibraryId.set(libraryId, libraryPromptIds)
  }

  for (const promptId of promptIds) {
    promptLocationById.set(promptId, {
      libraryId,
      libraryPath,
      folderName,
      promptCollectionId
    })
    libraryPromptIds.add(promptId)
    nextPromptIds.add(promptId)
  }

  promptIdsByPromptCollectionId.set(promptCollectionId, nextPromptIds)
}

export const getLibraryPath = (libraryId: string): string | null => {
  return libraryPathById.get(libraryId) ?? null
}

export const getPromptCollectionLocation = (
  promptCollectionId: string
): { libraryId: string; libraryPath: string; folderName: string } | null => {
  return promptCollectionLocationById.get(promptCollectionId) ?? null
}

export const getPromptLocation = (
  promptId: string
): {
  libraryId: string
  libraryPath: string
  folderName: string
  promptCollectionId: string
} | null => {
  return promptLocationById.get(promptId) ?? null
}

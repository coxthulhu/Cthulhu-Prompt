let selectedLibraryId = $state<string | null>(null)

export const getSelectedLibraryId = (): string | null => {
  return selectedLibraryId
}

export const setSelectedLibraryId = (libraryId: string | null): void => {
  selectedLibraryId = libraryId
}

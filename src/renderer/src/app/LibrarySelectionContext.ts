import { getContext, setContext } from 'svelte'

const LIBRARY_SELECTION_CONTEXT = Symbol('library-selection')

export type LibrarySelectionContext = {
  selectedLibraryId: string | null
}

export const setLibrarySelectionContext = (value: LibrarySelectionContext): void => {
  setContext(LIBRARY_SELECTION_CONTEXT, value)
}

export const getLibrarySelectionContext = (): LibrarySelectionContext => {
  return getContext<LibrarySelectionContext>(LIBRARY_SELECTION_CONTEXT)
}

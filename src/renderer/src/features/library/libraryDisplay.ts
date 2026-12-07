// Derive the library name from the selected folder path.
export const getLibraryFolderName = (libraryPath: string): string => {
  const segments = libraryPath.split(/[\\/]+/).filter(Boolean)
  return segments.length ? segments[segments.length - 1] : libraryPath
}

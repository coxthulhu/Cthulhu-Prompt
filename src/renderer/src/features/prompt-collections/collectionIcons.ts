import { FileText, Layers, Repeat } from '@lucide/svelte'

/** Collection identity shared by the picker, New Tab, app toolbar, and collection header. */
export const collectionIcons = { prompt: FileText, workflow: Layers, routine: Repeat } as const

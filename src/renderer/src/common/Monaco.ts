import * as monaco from 'monaco-editor'
import { getService, IFileService, ITextFileService } from '@codingame/monaco-vscode-api'
import { EditorExtensionsRegistry } from '@codingame/monaco-vscode-api/vscode/vs/editor/browser/editorExtensions'

export const PROMPT_EDITOR_MODEL_URI_ROOT = '/cthulhu-prompt'

/** Editor features the app leaves out of every editor. Inline completions (ghost text) has no providers in the app,
    and each instance adds a `<style>` element to the document when created and removes it when disposed, so editors
    building and disposing while a collection scrolls would keep changing the document's stylesheets. */
const EXCLUDED_EDITOR_CONTRIBUTION_IDS = new Set(['editor.contrib.inlineCompletionsController'])
const getRegisteredEditorContributions = EditorExtensionsRegistry.getEditorContributions
// Side effect: every editor reads its features from this registry when it is created.
Object.assign(EditorExtensionsRegistry, {
  getEditorContributions: () =>
    getRegisteredEditorContributions().filter((contribution) => !EXCLUDED_EDITOR_CONTRIBUTION_IDS.has(contribution.id))
})

// Note: closeFindWidget stays enabled so Esc can still dismiss any stray widget.
const DISABLED_FIND_COMMANDS = [
  'actions.find',
  'actions.findWithSelection',
  'editor.actions.findWithArgs',
  'editor.action.startFindReplaceAction',
  'editor.action.nextMatchFindAction',
  'editor.action.previousMatchFindAction',
  'editor.action.goToMatchFindAction',
  'editor.action.nextSelectionMatchFindAction',
  'editor.action.previousSelectionMatchFindAction',
  'toggleFindCaseSensitive',
  'toggleFindWholeWord',
  'toggleFindRegex',
  'toggleFindInSelection',
  'togglePreserveCase',
  'editor.action.replaceOne',
  'editor.action.replaceAll',
  'editor.action.selectAllMatches'
] as const

// Disable Monaco's built-in find/replace widget so we can use our external dialog.
DISABLED_FIND_COMMANDS.forEach((id) => {
  monaco.editor.addCommand({ id, run: () => {} })
})
monaco.editor.addKeybindingRules([
  { keybinding: monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyF, command: null },
  { keybinding: monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyH, command: null },
  { keybinding: monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | monaco.KeyCode.KeyF, command: null },
  { keybinding: monaco.KeyMod.Alt | monaco.KeyCode.KeyC, command: null },
  { keybinding: monaco.KeyMod.Alt | monaco.KeyCode.KeyW, command: null },
  { keybinding: monaco.KeyMod.Alt | monaco.KeyCode.KeyR, command: null },
  { keybinding: monaco.KeyMod.Alt | monaco.KeyCode.KeyL, command: null },
  { keybinding: monaco.KeyMod.Alt | monaco.KeyCode.KeyP, command: null },
  { keybinding: monaco.KeyCode.F3, command: null },
  { keybinding: monaco.KeyMod.Shift | monaco.KeyCode.F3, command: null },
  { keybinding: monaco.KeyMod.CtrlCmd | monaco.KeyCode.F3, command: null },
  { keybinding: monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.F3, command: null },
  {
    keybinding: monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Digit1,
    command: null
  },
  { keybinding: monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | monaco.KeyCode.Enter, command: null },
  { keybinding: monaco.KeyMod.Alt | monaco.KeyCode.Enter, command: null }
])

export const createPromptEditorModelUri = (promptId: string): monaco.Uri => {
  return monaco.Uri.file(`${PROMPT_EDITOR_MODEL_URI_ROOT}/prompts/${promptId}.md`)
}

export const createPromptInstructionSetEditorModelUri = (instructionSetId: string): monaco.Uri => {
  return monaco.Uri.file(`${PROMPT_EDITOR_MODEL_URI_ROOT}/instruction-sets/${instructionSetId}.md`)
}

/** Keeps note models independent of their owning prompt or instruction set. */
export const createNoteEditorModelUri = (noteId: string): monaco.Uri =>
  monaco.Uri.file(`${PROMPT_EDITOR_MODEL_URI_ROOT}/notes/${noteId}.md`)

/** Creates the Monaco model URI for one management-dialog Markdown draft. */
export const createManagementDraftModelUri = (draftKey: string): monaco.Uri =>
  monaco.Uri.file(`${PROMPT_EDITOR_MODEL_URI_ROOT}/management-drafts/${draftKey}.md`)

/** Markdown using the constructs prompts commonly contain, so the grammar warmup compiles the rules they reach. */
const GRAMMAR_WARMUP_MARKDOWN = [
  '# Heading',
  '',
  'Text with **bold**, *italic*, `code` and a [link](https://example.com).',
  '',
  '- Item',
  '  1. Nested item',
  '',
  '> Quote',
  '',
  '```',
  'Code',
  '```'
].join('\n')

/** Creates and disposes an editor, then colors sample Markdown, so the first real editors skip Monaco's one-time
    setup. Monaco loads the Markdown grammar asynchronously and compiles its rules (~250 ms) the first time it colors
    text on the main thread, which otherwise happens when an editor first restores saved view state. */
export const warmupMonacoEditor = async (): Promise<void> => {
  const warmupHost = document.createElement('div')
  warmupHost.style.position = 'fixed'
  warmupHost.style.left = '-10000px'
  warmupHost.style.top = '0'
  warmupHost.style.width = '1px'
  warmupHost.style.height = '1px'
  document.body.append(warmupHost)

  const warmupModelReference = await monaco.editor.createModelReference(
    monaco.Uri.file(`${PROMPT_EDITOR_MODEL_URI_ROOT}/warmup.md`),
    ''
  )
  const warmupEditor = monaco.editor.create(warmupHost, {
    model: warmupModelReference.object.textEditorModel,
    minimap: { enabled: false },
    dimension: { width: 1, height: 1 }
  })

  warmupEditor.dispose()
  warmupModelReference.dispose()
  warmupHost.remove()

  // Side effect: waits for the Markdown grammar to load, then tokenizes with it on the main thread, compiling its rules.
  await monaco.editor.colorize(GRAMMAR_WARMUP_MARKDOWN, 'markdown', {})
}

export { monaco }

/** Releases Monaco's retained library models and virtual files after application saves finish. */
export const clearLibraryMonacoModels = async (): Promise<void> => {
  /** Monaco's text-file cache can retain dirty models after their editors unmount. */
  const textFileService = await getService(ITextFileService)
  await Promise.all(
    textFileService.files.models
      .filter((model) => model.resource.path.startsWith(`${PROMPT_EDITOR_MODEL_URI_ROOT}/`))
      .map(async (model) => {
        // Application autosave already persisted this text; release Monaco's separate dirty state.
        await model.revert({ soft: true })
        model.dispose()
      })
  )
  /** Virtual editor files are separate from the user's on-disk library. */
  const fileService = await getService(IFileService)
  /** Shared virtual root exists once Monaco has created its first model. */
  const root = monaco.Uri.file(PROMPT_EDITOR_MODEL_URI_ROOT)
  if (await fileService.exists(root)) {
    await fileService.del(root, { recursive: true })
  }
}

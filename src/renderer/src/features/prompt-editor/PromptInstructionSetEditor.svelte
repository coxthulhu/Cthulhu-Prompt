<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import { createPromptInstructionSetEditorModelUri } from '@renderer/common/Monaco'
  import {
    setPromptInstructionSetText,
    setPromptInstructionSetTitle
  } from '@renderer/data/UiState/client-state/PromptInstructionSetClientStateMutations.svelte.ts'
  import { PROMPT_INSTRUCTION_SET_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX } from './promptEditorSizing'
  import MarkdownContentEditor from './MarkdownContentEditor.svelte'

  type Props = Omit<
    ComponentProps<typeof MarkdownContentEditor>,
    | 'metadataInstructionSetLabel'
    | 'metadataInstructionSetState'
    | 'modelUri'
    | 'compactLayoutMaxWidthPx'
    | 'onTitleChange'
    | 'onTextChange'
  >

  let { promptId, ...props }: Props = $props()
</script>

<MarkdownContentEditor
  {...props}
  {promptId}
  contentKind="instructionSet"
  metadataInstructionSetLabel={null}
  modelUri={createPromptInstructionSetEditorModelUri(promptId)}
  compactLayoutMaxWidthPx={PROMPT_INSTRUCTION_SET_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX}
  onTitleChange={(title) => setPromptInstructionSetTitle(promptId, title)}
  onTextChange={(text, measurement) =>
    setPromptInstructionSetText(promptId, text, measurement)}
/>

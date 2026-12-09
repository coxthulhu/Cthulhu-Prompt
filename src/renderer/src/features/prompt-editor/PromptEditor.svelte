<script lang="ts">
  import { INSTRUCTION_SET_NOT_SELECTED_LABEL } from '@renderer/common/emptyStateText'
  import type { ComponentProps } from 'svelte'
  import {
    setPromptText,
    setPromptTitle
  } from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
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
  metadataInstructionSetLabel={props.promptDraftRecord.instructionSetName ?? INSTRUCTION_SET_NOT_SELECTED_LABEL}
  metadataInstructionSetState={props.promptDraftRecord.instructionSetState ?? 'not-selected'}
  onTitleChange={(title) => setPromptTitle(promptId, title)}
  onTextChange={(text, measurement) => setPromptText(promptId, text, measurement)}
/>

<script lang="ts">
  import { WORKFLOW_NOT_SELECTED_LABEL } from '@renderer/common/emptyStateText'
  import type { ComponentProps } from 'svelte'
  import {
    setPromptText,
    setPromptTitle
  } from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
  import MarkdownContentEditor from './MarkdownContentEditor.svelte'

  type Props = Omit<
    ComponentProps<typeof MarkdownContentEditor>,
    | 'metadataWorkflowLabel'
    | 'metadataWorkflowState'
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
  metadataWorkflowLabel={props.promptDraftRecord.workflowName ?? WORKFLOW_NOT_SELECTED_LABEL}
  metadataWorkflowState={props.promptDraftRecord.workflowState ?? 'not-selected'}
  onTitleChange={(title) => setPromptTitle(promptId, title)}
  onTextChange={(text, measurement) => setPromptText(promptId, text, measurement)}
/>

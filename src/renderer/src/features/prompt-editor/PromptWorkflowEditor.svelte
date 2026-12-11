<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import { createPromptWorkflowEditorModelUri } from '@renderer/common/Monaco'
  import {
    setPromptWorkflowText,
    setPromptWorkflowTitle
  } from '@renderer/data/UiState/client-state/PromptWorkflowClientStateMutations.svelte.ts'
  import { PROMPT_WORKFLOW_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX } from './promptEditorSizing'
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
  contentKind="workflow"
  metadataWorkflowLabel={null}
  modelUri={createPromptWorkflowEditorModelUri(promptId)}
  compactLayoutMaxWidthPx={PROMPT_WORKFLOW_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX}
  onTitleChange={(title) => setPromptWorkflowTitle(promptId, title)}
  onTextChange={(text, measurement) =>
    setPromptWorkflowText(promptId, text, measurement)}
/>

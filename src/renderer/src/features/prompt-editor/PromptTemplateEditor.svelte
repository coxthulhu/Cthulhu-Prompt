<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import { createPromptTemplateEditorModelUri } from '@renderer/common/Monaco'
  import {
    setPromptTemplateText,
    setPromptTemplateTitle
  } from '@renderer/data/UiState/client-state/PromptTemplateClientStateMutations.svelte.ts'
  import { PROMPT_TEMPLATE_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX } from './promptEditorSizing'
  import MarkdownContentEditor from './MarkdownContentEditor.svelte'

  type Props = Omit<
    ComponentProps<typeof MarkdownContentEditor>,
    | 'metadataTemplateLabel'
    | 'metadataTemplateState'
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
  contentKind="template"
  metadataTemplateLabel={null}
  modelUri={createPromptTemplateEditorModelUri(promptId)}
  compactLayoutMaxWidthPx={PROMPT_TEMPLATE_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX}
  onTitleChange={(title) => setPromptTemplateTitle(promptId, title)}
  onTextChange={(text, measurement) =>
    setPromptTemplateText(promptId, text, measurement)}
/>

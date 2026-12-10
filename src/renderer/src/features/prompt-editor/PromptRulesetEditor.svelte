<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import { createPromptRulesetEditorModelUri } from '@renderer/common/Monaco'
  import {
    setPromptRulesetText,
    setPromptRulesetTitle
  } from '@renderer/data/UiState/client-state/PromptRulesetClientStateMutations.svelte.ts'
  import { PROMPT_RULESET_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX } from './promptEditorSizing'
  import MarkdownContentEditor from './MarkdownContentEditor.svelte'

  type Props = Omit<
    ComponentProps<typeof MarkdownContentEditor>,
    | 'metadataRulesetLabel'
    | 'metadataRulesetState'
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
  contentKind="ruleset"
  metadataRulesetLabel={null}
  modelUri={createPromptRulesetEditorModelUri(promptId)}
  compactLayoutMaxWidthPx={PROMPT_RULESET_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX}
  onTitleChange={(title) => setPromptRulesetTitle(promptId, title)}
  onTextChange={(text, measurement) =>
    setPromptRulesetText(promptId, text, measurement)}
/>

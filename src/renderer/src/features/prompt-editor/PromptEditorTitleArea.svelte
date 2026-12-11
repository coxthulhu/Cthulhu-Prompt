<script lang="ts">
  import { PromptStatus } from '@shared/domain/prompt/Prompt'
  import PromptEditorTitleRow, {
    type PromptEditorTitleRowProps
  } from './PromptEditorTitleRow.svelte'

  type Props = PromptEditorTitleRowProps & {
    titleAreaHeightPx: number
    compactLayout?: boolean
  }

  let {
    trailingActions: renderTrailingActions,
    findRequest,
    title,
    draftText,
    initialText,
    copyText,
    modifiedAt = null,
    onTitleChange,
    onToolbarInteraction,
    fallbackTitle = '',
    rowId,
    scrollToWithinWindowBand,
    onDelete,
    onArchive,
    onRestore,
    onWorkflowSelect,
    onCopyWithWorkflow,
    onCopySuccess,
    onBeforeCopy,
    onStatusChange,
    onSelectionChange,
    onTitleEditorFocus,
    inputRef = $bindable(null),
    metadataWorkflowLabel = 'Workflow',
    metadataWorkflowState = 'not-selected',
    tokenCount,
    icon,
    copyLabel,
    copyTitle,
    deleteLabel,
    deleteDialogTitle,
    deleteDialogDescription,
    finalizedAt,
    status = PromptStatus.Todo,
    isEdited = false,
    titleAreaHeightPx,
    compactLayout = false,
    isNote = false
  }: Props = $props()
</script>

<div
  class="prompt-editor-title-area"
  style={`height:${titleAreaHeightPx}px; min-height:${titleAreaHeightPx}px; max-height:${titleAreaHeightPx}px;`}
>
  <PromptEditorTitleRow
    {findRequest}
    {title}
    {draftText}
    {initialText}
    {copyText}
    {modifiedAt}
    {onTitleChange}
    {onToolbarInteraction}
    {fallbackTitle}
    {rowId}
    {scrollToWithinWindowBand}
    {onDelete}
    {onArchive}
    {onRestore}
    {onWorkflowSelect}
    {onCopyWithWorkflow}
    {onCopySuccess}
    {onBeforeCopy}
    {onStatusChange}
    {onSelectionChange}
    {onTitleEditorFocus}
    bind:inputRef
    {metadataWorkflowLabel}
    {metadataWorkflowState}
    {tokenCount}
    {icon}
    {copyLabel}
    {copyTitle}
    {deleteLabel}
    {deleteDialogTitle}
    {deleteDialogDescription}
    {finalizedAt}
    {status}
    {isEdited}
    {compactLayout}
    {isNote}
  >
    {#snippet trailingActions()}
      {@render renderTrailingActions?.()}
    {/snippet}
  </PromptEditorTitleRow>
</div>

<style>
  .prompt-editor-title-area {
    display: grid;
    min-width: 0;
    overflow: hidden;
  }
</style>

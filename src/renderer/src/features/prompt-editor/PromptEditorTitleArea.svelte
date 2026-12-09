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
    onInstructionSetSelect,
    onCopyWithInstructionSet,
    onCopySuccess,
    onBeforeCopy,
    onStatusChange,
    onSelectionChange,
    onTitleEditorFocus,
    inputRef = $bindable(null),
    metadataInstructionSetLabel = 'Instruction Set',
    metadataInstructionSetState = 'not-selected',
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
    {onInstructionSetSelect}
    {onCopyWithInstructionSet}
    {onCopySuccess}
    {onBeforeCopy}
    {onStatusChange}
    {onSelectionChange}
    {onTitleEditorFocus}
    bind:inputRef
    {metadataInstructionSetLabel}
    {metadataInstructionSetState}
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

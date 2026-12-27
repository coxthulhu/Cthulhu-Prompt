<script lang="ts">
  import { onDestroy } from 'svelte'
  import {
    AlertCircle,
    AlertTriangle,
    AppWindow,
    Archive,
    BookBookmark,
    Check,
    ChevronRight,
    CircleCheck,
    CircleCheckBig,
    ClipboardList,
    Clock,
    Copy,
    CopyPlus,
    Database,
    Download,
    ExternalLink,
    FileText,
    Folder,
    Folders,
    HardDrive,
    IterationCw,
    Layers,
    ListRestart,
    ListTodo,
    Loader,
    MoreHorizontal,
    Pencil,
    Pin,
    Plus,
    RefreshCw,
    Repeat,
    Search,
    Settings,
    Sparkles,
    SquarePlus,
    Trash2,
    X
  } from '@lucide/svelte'
  import Accordion from '@renderer/features/sidebar/accordion/Accordion.svelte'
  import AccordionSection from '@renderer/features/sidebar/accordion/AccordionSection.svelte'
  import CardSurface, {
    type CardSurfaceVariant
  } from '@renderer/common/cthulhu-ui/layout/CardSurface.svelte'
  import DropdownPopupSimple, {
    type DropdownPopupItem
  } from '@renderer/common/cthulhu-ui/dropdowns/DropdownPopupSimple.svelte'
  import type { DropdownPopupMoreOptionsItem } from '@renderer/common/cthulhu-ui/dropdowns/DropdownPopupMoreOptions.svelte'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import Card from '@renderer/common/cthulhu-ui/layout/Card.svelte'
  import CardHeading from '@renderer/common/cthulhu-ui/layout/CardHeading.svelte'
  import CopyButton from '@renderer/common/cthulhu-ui/buttons/CopyButton.svelte'
  import CountDisplay from '@renderer/common/cthulhu-ui/layout/CountDisplay.svelte'
  import DraggableTitle from '@renderer/common/cthulhu-ui/layout/DraggableTitle.svelte'
  import StatusIndicator from '@renderer/common/cthulhu-ui/layout/StatusIndicator.svelte'
  import DisplayRow from '@renderer/common/cthulhu-ui/layout/DisplayRow.svelte'
  import ErrorDialog from '@renderer/common/cthulhu-ui/dialogs/ErrorDialog.svelte'
  import Popup from '@renderer/common/cthulhu-ui/dialogs/Popup.svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import FloatingValidationMessage from '@renderer/common/cthulhu-ui/forms/FloatingValidationMessage.svelte'
  import FolderInput from '@renderer/common/cthulhu-ui/FolderInput.svelte'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import LogoCell from '@renderer/common/cthulhu-ui/layout/LogoCell.svelte'
  import IconButton, {
    type IconButtonBaseVariant,
    type IconButtonHoverVariant,
    type IconButtonSize
  } from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import SplitIconButton from '@renderer/common/cthulhu-ui/buttons/SplitIconButton.svelte'
  import ToolbarButton from '@renderer/common/cthulhu-ui/buttons/ToolbarButton.svelte'
  import InlineTextButton from '@renderer/common/cthulhu-ui/buttons/InlineTextButton.svelte'
  import BlurredText from '@renderer/common/cthulhu-ui/buttons/BlurredText.svelte'
  import LinkButton from '@renderer/common/cthulhu-ui/buttons/LinkButton.svelte'
  import MessageRow from '@renderer/common/cthulhu-ui/layout/MessageRow.svelte'
  import Row from '@renderer/common/cthulhu-ui/layout/Row.svelte'
  import LoadingOverlay from '@renderer/common/cthulhu-ui/loading/LoadingOverlay.svelte'
  import ProgressBar from '@renderer/common/cthulhu-ui/loading/ProgressBar.svelte'
  import Spinner from '@renderer/common/cthulhu-ui/loading/Spinner.svelte'
  import NumericStepperInput from '@renderer/common/cthulhu-ui/forms/NumericStepperInput.svelte'
  import SelectorButton from '@renderer/common/cthulhu-ui/selectors/SelectorButton.svelte'
  import OptionCardFrame from '@renderer/common/cthulhu-ui/selectors/OptionCardFrame.svelte'
  import OptionCardSelector, {
    type OptionCardSelectorItem
  } from '@renderer/common/cthulhu-ui/selectors/OptionCardSelector.svelte'
  import SimpleSelectorButton, {
    type SimpleSelectorButtonItem
  } from '@renderer/common/cthulhu-ui/selectors/SimpleSelectorButton.svelte'
  import ControlRow from '@renderer/common/cthulhu-ui/forms/ControlRow.svelte'
  import LabeledField from '@renderer/common/cthulhu-ui/forms/LabeledField.svelte'
  import LabeledTextField from '@renderer/common/cthulhu-ui/forms/LabeledTextField.svelte'
  import TextInput from '@renderer/common/cthulhu-ui/forms/TextInput.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import ToggleButton from '@renderer/common/cthulhu-ui/buttons/ToggleButton.svelte'
  import ValuePill from '@renderer/common/cthulhu-ui/layout/ValuePill.svelte'
  import WarningBox from '@renderer/common/cthulhu-ui/layout/WarningBox.svelte'
  import WindowPlusIcon from '@renderer/common/icons/WindowPlusIcon.svelte'
  import claudeLogo from '@renderer/assets/logos/claude.svg'

  /** Compare five Lucide icons and three custom designs for New Window. */
  const newWindowIcons = [
    { label: 'Plus', icon: Plus },
    { label: 'AppWindow', icon: AppWindow },
    { label: 'SquarePlus', icon: SquarePlus },
    { label: 'CopyPlus', icon: CopyPlus },
    { label: 'ExternalLink', icon: ExternalLink },
    // A keeps the AppWindow title bar and centers the plus below it.
    {
      label: 'Custom A',
      path: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M2 8h20 M6 4v4 M10 4v4 M9 14h6 M12 11v6'
    },
    // B opens the lower-right corner to make room for a larger plus.
    {
      label: 'Custom B',
      path: 'M12 19H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6 M2 8h18 M14 18h8 M18 14v8'
    },
    { label: 'Custom C (current)', icon: WindowPlusIcon }
  ]
  /** Compare repeatable collection icons at several sizes and in the controls that use them. */
  const collectionIcons = [
    { label: 'Repeat', icon: Repeat, description: 'A rectangular loop suggests running the collection again.' },
    { label: 'ListRestart', icon: ListRestart, description: 'A restart arrow pairs with a list like the one on the Active folder.' },
    { label: 'IterationCw', icon: IterationCw, description: 'A clockwise arrow loops back on itself.' },
    { label: 'BookBookmark', icon: BookBookmark, description: 'A bookmarked book suggests a saved favorite.' }
  ]

  /** Stable identity for the Test Screen accordion demo. */
  const TEST_ACCORDION_PERSISTENCE_ID = 'test-screen-prompt-status'
  /** Prompt-like rows owned by the Research accordion section. */
  const researchAccordionItems = [
    'Compare sidebar patterns',
    'Audit interaction requirements',
    'Review persistence'
  ]
  /** Prompt-like rows owned by the Active accordion section. */
  const activeAccordionItems = [
    'Map the current implementation',
    'Draft the implementation plan',
    'Add coverage'
  ]
  /** Prompt-like rows owned by the Completed accordion section. */
  const completedAccordionItems = [
    'Confirm requirements',
    'Review the visual mockup',
    'Choose section heights'
  ]

  const CardSurfaceVariants: CardSurfaceVariant[] = ['default', 'overlay']
  const IconButtonBaseVariants: IconButtonBaseVariant[] = ['normal', 'dim', 'muted']
  const IconButtonHoverVariants: IconButtonHoverVariant[] = [
    'neutral',
    'accent',
    'success',
    'danger',
    'glyph'
  ]
  /** Include every supported size so the gallery also covers rectangular title actions. */
  const IconButtonSizes: IconButtonSize[] = ['default', 'large', 'compact', 'compact-large-icon', 'tiny', 'sidebar-rail']
  const collectionDropdownItems: DropdownPopupItem[] = [
    { id: 'open', label: 'Open', icon: Folder, variant: 'accent' },
    { id: 'pin', label: 'Pin to sidebar', icon: Pin },
    { id: 'export', label: 'Export collection', icon: Download },
    { id: 'archive', label: 'Archive collection', icon: Archive },
    { id: 'delete', label: 'Delete collection', icon: Trash2, variant: 'danger' }
  ]
  const promptDropdownItems: DropdownPopupItem[] = [
    { id: 'improve', label: 'Improve wording', icon: Sparkles, variant: 'accent' },
    { id: 'copy', label: 'Copy Task', icon: ClipboardList },
    { id: 'duplicate', label: 'Duplicate', icon: Copy },
    { id: 'rename', label: 'Rename', icon: Pencil },
    { id: 'delete', label: 'Delete task', icon: Trash2, variant: 'danger' }
  ]
  const detailedDropdownItems: DropdownPopupMoreOptionsItem[] = [
    {
      id: 'engineering',
      label: 'Engineering Workflows',
      detailParts: ['18 tasks', 'Updated 12m ago'],
      icon: Folder
    },
    {
      id: 'release',
      label: 'Release Notes',
      detailParts: ['9 tasks', 'Updated 1h ago'],
      icon: FileText
    },
    {
      id: 'review',
      label: 'Code Review',
      detailParts: ['14 tasks', 'Updated yesterday'],
      icon: ClipboardList
    }
  ]
  /** Semantic selector samples verify that status colors remain stable through interaction. */
  const semanticSelectorItems: SimpleSelectorButtonItem[] = [
    {
      id: 'in-progress',
      label: 'In Progress',
      icon: Loader,
      tone: 'warning'
    },
    {
      id: 'completed',
      label: 'Completed',
      icon: Check,
      tone: 'success'
    }
  ]
  /** Option card samples give the cards different bullet counts, and one bullet long enough to wrap, so the cards
      show their equal heights and hanging bullet lines. */
  const optionCardSelectorItems: OptionCardSelectorItem<'tasks' | 'workflows'>[] = [
    {
      id: 'tasks',
      label: 'Task Prompts',
      bullets: [
        'One-time tasks for individual pieces of work',
        'Refined with the AI and checked off when they are complete',
        'Guided by applied workflows'
      ],
      icon: FileText,
      testId: 'test-screen-option-card-tasks'
    },
    {
      id: 'workflows',
      label: 'Workflows',
      bullets: ['Reusable instructions that wrap a task', 'Describe how the AI should work and respond'],
      icon: Layers,
      testId: 'test-screen-option-card-workflows'
    }
  ]
  const iconButtonMoreOptionsItems: DropdownPopupMoreOptionsItem[] = [
    {
      id: 'copy-markdown',
      label: 'Copy as Markdown',
      detail: 'Include title and task body',
      icon: ClipboardList
    },
    {
      id: 'duplicate-prompt',
      label: 'Duplicate Task',
      detail: 'Create a copy in this collection',
      icon: Copy
    },
    {
      id: 'archive-prompt',
      label: 'Archive Task',
      detail: 'Move out of active task lists',
      icon: Archive
    }
  ]
  const errorDialogText = 'Invalid library path\nC:\\Source\\PromptApps\\MissingLibrary'
  const TEST_LOADING_OVERLAY_VISIBLE_MS = 5000

  let fontSizeStepperValue = $state('14')
  let minLinesStepperValue = $state('8')
  let libraryNameValue = $state('Engineering Prompts')
  let readonlyPathValue = $state('C:\\Source\\PromptApps\\CthulhuPromptPublic')
  let folderInputValue = $state('')
  // Interactive gallery state demonstrates the controlled ToolbarButton toggle API.
  let toolbarButtonPressed = $state(true)
  /** Swap sample addresses to demonstrate concealment when the value changes. */
  let alternateEmail = $state(false)
  /** Live disabled state exercises updates without remounting the button samples. */
  let buttonSamplesDisabled = $state(true)
  /** Visible activation count exposes unintended callbacks from disabled controls. */
  let buttonSampleActivations = $state(0)
  /** Records native button activation for the interactive disabled-state gallery. */
  const recordButtonSampleActivation = () => { buttonSampleActivations += 1 }
  let togglePressed = $state(true)
  let ErrorDialogOpen = $state(false)
  let ConfirmationDialogOpen = $state(false)
  /** Visibility of the confirmation sample that requires typing the confirmation word. */
  let typedConfirmationDialogOpen = $state(false)
  /** Gallery popup visibility remains controllable while user dismissal is disabled. */
  let popupOpen = $state(false)
  /** Live toggle demonstrates interaction blocking without replacing popup content. */
  let popupBackdrop = $state(false)
  /** Live toggle gates the close button, Escape, and outside clicks together. */
  let popupCloseDisabled = $state(false)
  /** Selects the gallery anchor instead of the viewport for bottom-left placement. */
  let popupAnchored = $state(false)
  /** Gallery sample whose live bounds supply the optional popup anchor. */
  let popupAnchor = $state<HTMLElement>()
  let selectedDetailedDropdownItem = $state(detailedDropdownItems[0]!)
  /** Interactive option card selection in the Selectors gallery. */
  let selectedOptionCardId = $state<'tasks' | 'workflows'>('tasks')
  /** The compact navigation example changes location independently of the choice group. */
  let currentCardId = $state<'tasks' | 'workflows'>('tasks')
  let testLoadingOverlayActive = $state(false)
  // Gallery controls update the shared progress bar's value and percentage together.
  let progressBarValue = $state(64)
  let testLoadingOverlayTimeoutId: number | null = null

  const clearTestLoadingOverlayTimeout = (): void => {
    if (testLoadingOverlayTimeoutId !== null) {
      window.clearTimeout(testLoadingOverlayTimeoutId)
      testLoadingOverlayTimeoutId = null
    }
  }

  const showTestLoadingOverlay = (): void => {
    clearTestLoadingOverlayTimeout()
    testLoadingOverlayActive = true
    testLoadingOverlayTimeoutId = window.setTimeout(() => {
      testLoadingOverlayActive = false
      testLoadingOverlayTimeoutId = null
    }, TEST_LOADING_OVERLAY_VISIBLE_MS)
  }

  // Side effect: clear the demo overlay timer when leaving the test screen.
  onDestroy(() => {
    clearTestLoadingOverlayTimeout()
  })
</script>

{#snippet componentTitle(title: string, description?: string)}
  <div class="component-title-block">
    <Title {title} variant="small" />
    {#if description}
      <p class="component-title-description text-sm">{description}</p>
    {/if}
  </div>
{/snippet}

{#snippet componentLabel(label: string)}
  <span class="component-sample-label text-xs">{label}</span>
{/snippet}

<div class="test-screen-shell" data-testid="test-screen">
  <div class="test-screen-content">
    <header class="test-screen-header">
      <div class="test-screen-title-block">
        <Title title="Cthulhu UI Test Screen" />
        <p class="component-title-description text-sm">
          Renderer component gallery for the shared Cthulhu UI surface.
        </p>
      </div>

      <Button
        icon={Loader}
        text="Show LoadingOverlay"
        variant="accent"
        testId="test-screen-show-loading-overlay"
        onclick={showTestLoadingOverlay}
      />
    </header>

    <section class="component-grid">
      <!-- Keep Icon Candidates as the permanent home for icon comparisons. -->
      <div class="component-section col-span-full" data-testid="icon-candidates">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle(
              'Icon Candidates',
              'Do not delete this section. When the user requests icon candidates, replace the examples below.'
            )}

            {@render componentLabel('New Window icons · Title bar size (20px) above, enlarged preview (32px) below')}
            <div class="grid grid-cols-2 gap-4 text-[var(--ui-secondary-icon-glyph)] sm:grid-cols-4 lg:grid-cols-8">
              {#each newWindowIcons as { label, icon: Icon, path } (label)}
                <div class="grid justify-items-center gap-3">
                  {#each [20, 32] as size (size)}
                    {#if Icon}
                      <Icon {size} strokeWidth={1.5} aria-hidden="true" />
                    {:else}
                      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d={path} />
                      </svg>
                    {/if}
                  {/each}
                  {@render componentLabel(label)}
                </div>
              {/each}
            </div>

            {@render componentLabel('Repeatable collections · Icon buttons and New Tab tiles')}
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {#each collectionIcons as { label, icon: Icon, description } (label)}
                <div class="grid min-w-0 grid-rows-[auto_1fr_auto_auto] gap-2 rounded-[var(--cthulhu-ui-radius-control)] border border-[var(--ui-neutral-muted-border)] p-3">
                  <div class="flex items-center gap-2">
                    <IconButton icon={Icon} {label} title={label} />
                    <span class="sample-title text-sm">{label}</span>
                  </div>
                  <p class="component-title-description text-sm">{description}</p>
                  <div class="flex items-end gap-3">
                    {#each [14, 18, 24, 32] as size (size)}
                      <div class="grid justify-items-center gap-1">
                        <span class="icon-only-sample text-[var(--ui-hoverable-icon-glyph)]">
                          <Icon {size} aria-hidden="true" />
                        </span>
                        <span class="component-title-description text-xs">{size}px</span>
                      </div>
                    {/each}
                  </div>
                  <SelectorButton
                    variant="tile"
                    icon={Icon}
                    text="Daily Standup"
                    detailParts={['5 Routines', 'Today']}
                    chevron="navigate-on-hover"
                  />
                </div>
              {/each}
            </div>
          </div>
        </CardSurface>
      </div>

      <div class="component-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle('CardSurface', 'All surface variants.')}

            <div class="variant-grid">
              {#each CardSurfaceVariants as variant (variant)}
                <div class="sample-card">
                  <CardSurface {variant}>
                    <div class="sample-card-content">
                      <div class="sample-title text-sm">CardSurface: {variant}</div>
                      <p>Prompt library metadata, compact controls, or nested content.</p>
                    </div>
                  </CardSurface>
                </div>
              {/each}
            </div>
          </div>
        </CardSurface>
      </div>

      <div id="action-buttons" class="component-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle(
              'Action buttons',
              'Copy, link, icon text, and icon cell samples.'
            )}

            <div class="component-sample-grid">
              <div class="component-sample">
                {@render componentLabel('CopyButton')}
                <CopyButton
                  text="Copyable prompt text"
                  label="Copy Task"
                  copiedLabel="Copied Task"
                  testId="test-screen-copy-button"
                />
              </div>
              <div class="component-sample">
                {@render componentLabel('Button appearances')}
                <div class="variant-controls">
                  <Button
                    icon={Plus}
                    text="Filled"
                    variant="accent"
                    testId="test-screen-accent-button"
                  />
                  <Button icon={Archive} text="Neutral" testId="test-screen-neutral-button" />
                  <Button
                    icon={AlertCircle}
                    text="Danger"
                    variant="danger"
                    testId="test-screen-danger-button"
                  />
                  <Button
                    icon={Archive}
                    text="Outline"
                    appearance="outline"
                    testId="test-screen-outline-button"
                  />
                  <Button
                    icon={RefreshCw}
                    text="Busy"
                    appearance="outline"
                    busy
                    testId="test-screen-busy-button"
                  />
                </div>
              </div>
              <div class="component-sample">
                {@render componentLabel('ToolbarButton')}
                <div class="variant-controls">
                  <ToolbarButton
                    icon={Sparkles}
                    text="Improve"
                    testId="test-screen-neutral-icon-text-button"
                  />
                  <ToolbarButton
                    icon={Archive}
                    text="Archive"
                    hoverVariant="accent"
                    testId="test-screen-accent-icon-text-button"
                  />
                  <ToolbarButton
                    icon={Plus}
                    pressedIcon={Check}
                    pressedHoverIcon={X}
                    text="Description"
                    pressed={toolbarButtonPressed}
                    testId="test-screen-toggle-icon-text-button"
                    onclick={() => {
                      toolbarButtonPressed = !toolbarButtonPressed
                    }}
                  />
                </div>
              </div>
              <div class="component-sample">
                {@render componentLabel('SplitIconButton')}
                <div class="variant-controls icon-only-controls">
                  <SplitIconButton
                    icon={Copy}
                    label="Copy Task"
                    title="Copy Task"
                    mainHoverVariant="accent"
                    moreOptionsHoverVariant="neutral"
                    moreOptions={iconButtonMoreOptionsItems}
                    menuTestId="icon-button-more-options-menu"
                    moreOptionsTestId="icon-button-more-options-chevron"
                  />
                  <SplitIconButton
                    icon={Copy}
                    label="Options disabled"
                    title="Options disabled"
                    moreOptions={iconButtonMoreOptionsItems}
                    moreOptionsDisabled
                    testId="test-screen-split-options-disabled"
                    moreOptionsTestId="test-screen-split-options-disabled-chevron"
                    onclick={recordButtonSampleActivation}
                  />
                </div>
              </div>
              <div class="component-sample">
                {@render componentLabel('LinkButton')}
                <LinkButton href="#action-buttons" text="Anchor link" icon={Download}
                  testId="test-screen-link-button" />
              </div>
              <!-- Live samples demonstrate native disabling, tab order, and disabled links. -->
              <div class="component-sample">
                {@render componentLabel('Button interaction')}
                <Button
                  text={buttonSamplesDisabled ? 'Enable samples' : 'Disable samples'}
                  testId="test-screen-toggle-button-disabled"
                  onclick={() => { buttonSamplesDisabled = !buttonSamplesDisabled }}
                />
                <div class="variant-controls" data-testid="test-screen-button-interaction">
                  <Button text="Action" disabled={buttonSamplesDisabled}
                    testId="test-screen-disable-action" onclick={recordButtonSampleActivation} />
                  <IconButton icon={Plus} label="Icon action" disabled={buttonSamplesDisabled}
                    testId="test-screen-disable-icon" onclick={recordButtonSampleActivation} />
                  <ToolbarButton icon={Plus} text="Toolbar action" disabled={buttonSamplesDisabled}
                    testId="test-screen-disable-toolbar" onclick={recordButtonSampleActivation} />
                  <LinkButton href="#action-buttons" text="Link action" disabled={buttonSamplesDisabled}
                    testId="test-screen-disable-link" />
                  <ToggleButton pressed={false} disabled={buttonSamplesDisabled}
                    testId="test-screen-disable-toggle" onclick={recordButtonSampleActivation} />
                  <SplitIconButton icon={Copy} label="Split action" moreOptions={iconButtonMoreOptionsItems}
                    disabled={buttonSamplesDisabled} testId="test-screen-disable-split"
                    moreOptionsTestId="test-screen-disable-split-menu"
                    onclick={recordButtonSampleActivation} />
                  <SimpleSelectorButton label="Disabled selector" items={detailedDropdownItems}
                    selectedItem={detailedDropdownItems[0]!} disabled={buttonSamplesDisabled}
                    testId="test-screen-disable-selector" />
                </div>
                <Button text="Focus target" testId="test-screen-button-focus-target" />
                <span data-testid="test-screen-button-activations">{buttonSampleActivations}</span>
              </div>
              <div class="component-sample">
                {@render componentLabel('IconCell')}
                <div class="variant-controls">
                  <IconCell
                    icon={Folder}
                    variant="standard"
                    data-testid="test-screen-icon-cell-standard"
                  />
                  <IconCell
                    icon={FileText}
                    variant="title"
                    data-testid="test-screen-icon-cell-title"
                  />
                  <IconCell
                    icon={Folder}
                    variant="compact"
                    data-testid="test-screen-icon-cell-compact"
                  />
                  <IconCell
                    icon={FileText}
                    variant="small"
                    data-testid="test-screen-icon-cell-small"
                  />
                  <IconCell
                    icon={Folder}
                    variant="menu"
                    data-testid="test-screen-icon-cell-menu"
                  />
                </div>
              </div>
              <div class="component-sample">
                {@render componentLabel('LogoCell')}
                <div class="variant-controls">
                  <LogoCell src={claudeLogo} />
                  <LogoCell src={claudeLogo} disabled />
                </div>
              </div>
              <div class="component-sample">
                {@render componentLabel('InlineTextButton')}
                <div class="variant-controls">
                  <InlineTextButton text="Muted" testId="test-screen-muted-inline-button" />
                  <InlineTextButton text="Secondary" baseVariant="secondary" />
                </div>
              </div>
              <!-- A fictional email demonstrates BlurredText within a line of styled text. -->
              <div class="component-sample">
                {@render componentLabel('BlurredText')}
                <p class="text-sm font-semibold">
                  Email
                  <BlurredText
                    text={alternateEmail ? 'jo@example.org' : 'alex@example.com'}
                    label="email address"
                    testId="test-screen-blurred-email"
                  />
                </p>
                <InlineTextButton
                  text="Change email"
                  class="justify-self-start"
                  testId="test-screen-change-email"
                  onclick={() => { alternateEmail = !alternateEmail }}
                />
              </div>
              <div class="component-sample">
                {@render componentLabel('SelectorButton')}
                <div class="stack">
                  <SelectorButton
                    icon={Folder}
                    text="Idle selector"
                    detail="Hover to compare"
                    chevron="dropdown"
                    testId="test-screen-idle-selector-button"
                  />
                  <SelectorButton
                    icon={FileText}
                    text="Selected selector"
                    detail="Selected state"
                    selected
                    chevron="dropdown"
                    testId="test-screen-selected-selector-button"
                  />
                </div>
              </div>
            </div>
          </div>
        </CardSurface>
      </div>

      <div class="component-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle(
              'Card and rows',
              'Card, card heading, display row, setting row, value pill and inline code value pill, and count display composition.'
            )}

            <CardHeading
              label="CardHeading: Grouped cards"
              icon={Settings}
              subtitle="Heads a group of separate cards"
            />

            <CardSurface>
              <Row variant="card-header" class="p-4" label="Row: card-header" detail="Tinted strip with a logo">
                {#snippet leading()}
                  <LogoCell src={claudeLogo} />
                {/snippet}
                {#snippet trailing()}
                  <Button text="Action" appearance="outline" />
                {/snippet}
              </Row>
              <Row class="p-4" label="Row: loading" detail="Hidden until it loads" loadingText="Loading details..." />
            </CardSurface>

            <Card label="Card: Library details">
              <div class="flex flex-wrap items-center gap-6 p-4">
                <CountDisplay icon={FileText} count={24} label="Prompts" />
                <CountDisplay icon={Folders} count={3} label="Collections" />
                <CountDisplay count={0} label="Workflows" />
              </div>
              <DisplayRow
                icon={FileText}
                label="DisplayRow: Active library"
                detail="Prompt library metadata"
              >
                {#snippet trailing()}
                  <ValuePill text="ValuePill" />
                {/snippet}
              </DisplayRow>

              <ControlRow
                icon={Settings}
                label="ControlRow: Autosave drafts"
                detail="Keep prompt edits available between app launches"
              >
                {#snippet detailExtra()}
                  Control: ToggleButton
                {/snippet}

                {#snippet control()}
                  <ToggleButton
                    pressed={togglePressed}
                    onclick={() => {
                      togglePressed = !togglePressed
                    }}
                  />
                {/snippet}
              </ControlRow>
            </Card>

            <p class="text-sm leading-5">
              ValuePill code: Type
              <ValuePill variant="code" text="confirm" />
              to continue.
            </p>
          </div>
        </CardSurface>
      </div>

      <div class="component-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle('DropdownPopupSimple', 'Solid icon menu popup.')}

            <div class="stack">
              <div class="button-matrix">
                <div class="variant-row">
                  <span class="text-sm">DropdownPopupSimple: collections</span>
                  <div class="variant-controls">
                    <DropdownPopupSimple
                      label="Collection options"
                      items={collectionDropdownItems}
                      testId="collection-dropdown-menu"
                    >
                      {#snippet trigger(dropdown)}
                        <IconButton
                          icon={MoreHorizontal}
                          label="Collection options"
                          active={dropdown.open}
                          ariaHaspopup={dropdown.ariaHaspopup}
                          ariaExpanded={dropdown.ariaExpanded}
                          buttonAction={dropdown.triggerAction}
                          onclick={dropdown.toggle}
                        />
                      {/snippet}
                    </DropdownPopupSimple>
                  </div>
                </div>

                <div class="variant-row">
                  <span class="text-sm">DropdownPopupSimple: tasks</span>
                  <div class="variant-controls">
                    <DropdownPopupSimple
                      label="Task actions"
                      items={promptDropdownItems}
                      testId="prompt-dropdown-menu"
                    >
                      {#snippet trigger(dropdown)}
                        <IconButton
                          icon={MoreHorizontal}
                          label="Task actions"
                          ariaHaspopup={dropdown.ariaHaspopup}
                          ariaExpanded={dropdown.ariaExpanded}
                          buttonAction={dropdown.triggerAction}
                          onclick={dropdown.toggle}
                        />
                      {/snippet}
                    </DropdownPopupSimple>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </CardSurface>
      </div>

      <div class="component-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle('Selectors', 'Dropdown, tile, and option card selectors.')}

            <div class="stack">
              <div class="component-sample">
                {@render componentLabel('SimpleSelectorButton')}
                <SimpleSelectorButton
                  label="Select collection"
                  items={detailedDropdownItems}
                  selectedItem={selectedDetailedDropdownItem}
                  showIcon
                  testId="test-screen-neutral-simple-selector"
                  onselect={(item) => {
                    selectedDetailedDropdownItem = item
                  }}
                />
              </div>

              <div class="component-sample">
                {@render componentLabel('SimpleSelectorButton: large')}
                <SimpleSelectorButton
                  label="Large collection selector"
                  items={detailedDropdownItems}
                  selectedItem={selectedDetailedDropdownItem}
                  size="large"
                  showIcon
                  onselect={(item) => {
                    selectedDetailedDropdownItem = item
                  }}
                />
              </div>

              <div class="component-sample">
                {@render componentLabel('SimpleSelectorButton: semantic tones')}
                <div class="variant-controls">
                  <SimpleSelectorButton
                    label="Warning status"
                    items={semanticSelectorItems}
                    selectedItem={semanticSelectorItems[0]!}
                    showIcon
                    testId="test-screen-warning-simple-selector"
                  />
                  <SimpleSelectorButton
                    label="Success status"
                    items={semanticSelectorItems}
                    selectedItem={semanticSelectorItems[1]!}
                    showIcon
                    testId="test-screen-success-simple-selector"
                  />
                </div>
              </div>

              <div class="component-sample">
                {@render componentLabel('SelectorButton: tile and open tile with hover navigate chevron')}
                <div class="component-sample-grid">
                  <SelectorButton
                    variant="tile"
                    icon={FileText}
                    text="Bug Triage"
                    detailParts={['14 Tasks', 'Today']}
                    chevron="navigate-on-hover"
                    testId="test-screen-tile-selector"
                  />
                  <SelectorButton
                    variant="tile"
                    icon={Layers}
                    text="Code Review"
                    detailParts={['6 Workflows', 'Yesterday']}
                    openInTab
                    chevron="navigate-on-hover"
                    testId="test-screen-open-tile-selector"
                  />
                </div>
              </div>

              <div class="component-sample">
                {@render componentLabel('SelectorButton: large tile with counts, trailing details, and navigate chevron')}
                <div class="stack">
                  <SelectorButton
                    variant="tile"
                    size="large"
                    icon={Database}
                    text="Product Development"
                    detailParts={[
                      { icon: FileText, count: 47, text: 'Prompts' },
                      { icon: Folders, count: 6, text: 'Collections' }
                    ]}
                    trailingDetailParts={[{ icon: HardDrive, text: '1.8 MB' }]}
                    openInTab
                    openTitle="Currently open"
                    chevron="navigate"
                    ariaCurrent="true"
                    testId="test-screen-large-open-tile-selector"
                  />
                  <SelectorButton
                    variant="tile"
                    size="large"
                    icon={Database}
                    text="Client Website Redesign"
                    detailParts={[
                      { icon: FileText, count: 18, text: 'Prompts' },
                      { icon: Folders, count: 3, text: 'Collections' }
                    ]}
                    trailingDetailParts={[
                      { icon: Clock, text: 'Yesterday, 4:15 PM' },
                      { icon: HardDrive, text: '640 KB' }
                    ]}
                    chevron="navigate"
                    testId="test-screen-large-tile-selector"
                  />
                </div>
              </div>

              <div class="component-sample">
                {@render componentLabel('StatusIndicator')}
                <div class="variant-controls" data-testid="test-screen-status-indicators">
                  <StatusIndicator text="Open" tone="success" />
                  <StatusIndicator text="Open" tone="success" size="large" />
                  <StatusIndicator text="Pending" icon={Clock} />
                  <StatusIndicator text="Detected" icon={CircleCheck} tone="success" size="large" />
                  <StatusIndicator text="Needs attention" icon={AlertTriangle} tone="warning" size="large" />
                  <StatusIndicator text="Unavailable" icon={AlertCircle} tone="danger" size="large" />
                </div>
              </div>

              <div class="component-sample">
                {@render componentLabel('Spinner')}
                <div class="variant-controls" data-testid="test-screen-spinners">
                  <Spinner />
                  <Spinner size={24} />
                  <Spinner icon={RefreshCw} />
                  <IconButton icon={RefreshCw} label="Busy icon" busy testId="test-screen-busy-icon-button" />
                  <StatusIndicator text="Loading..." icon={Spinner} size="large" />
                </div>
              </div>

              <div class="component-sample">
                {@render componentLabel('OptionCardSelector')}
                <OptionCardSelector
                  label="Collection type"
                  items={optionCardSelectorItems}
                  selectedId={selectedOptionCardId}
                  class="max-w-[620px]"
                  testId="test-screen-option-card-selector"
                  onselect={(id) => {
                    selectedOptionCardId = id
                  }}
                />
              </div>

              <div class="component-sample">
                {@render componentLabel('OptionCardFrame: compact neutral navigation')}
                <div class="component-sample-grid">
                  {#each optionCardSelectorItems as item (item.id)}
                    <OptionCardFrame
                      label={item.label}
                      icon={item.icon}
                      size="compact"
                      selectionVariant="neutral"
                      aria-current={currentCardId === item.id ? 'location' : undefined}
                      testId={`test-screen-card-frame-${item.id}`}
                      onclick={() => { currentCardId = item.id }}
                    >
                      {#snippet trailing()}
                        <ChevronRight size={16} aria-hidden="true" />
                      {/snippet}
                      <span class="px-2.5 py-2 text-xs leading-4.5 text-(--ui-secondary-text)">{item.bullets[0]}</span>
                    </OptionCardFrame>
                  {/each}
                </div>
              </div>
            </div>
          </div>
        </CardSurface>
      </div>

      <div class="component-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle('Inputs', 'Text, folder, stepper, and toggle controls.')}

            <div class="form-grid">
              <div class="component-sample">
                {@render componentLabel('TextInput')}
                <TextInput
                  bind:value={libraryNameValue}
                  aria-label="Library name sample"
                  placeholder="Library name"
                />
              </div>
              <div class="component-sample">
                {@render componentLabel('TextInput: icon')}
                <TextInput
                  icon={Search}
                  aria-label="Search sample"
                  placeholder="Search projects and collections"
                />
              </div>
              <div class="component-sample">
                {@render componentLabel('TextInput: readonlyDisplay')}
                <TextInput
                  bind:value={readonlyPathValue}
                  readonlyDisplay
                  aria-label="Readonly library path sample"
                />
              </div>
              <div class="component-sample">
                {@render componentLabel('LabeledField')}
                <LabeledField title="Members" help="Help text describes the control below.">
                  {#snippet action()}
                    <Button icon={Plus} text="Add" appearance="outline" />
                  {/snippet}
                  <TextInput aria-label="Member name sample" placeholder="Name..." />
                </LabeledField>
              </div>
              <div class="component-sample">
                {@render componentLabel('LabeledTextField')}
                <LabeledTextField
                  id="test-screen-labeled-text-field"
                  title="Library Name"
                  help="Help text describes the field."
                  required
                  bind:value={libraryNameValue}
                />
              </div>
              <div class="component-sample validation-sample">
                {@render componentLabel('FloatingValidationMessage')}
                <FloatingValidationMessage
                  message="Library name is required."
                  textTestId="test-screen-floating-validation"
                >
                  <TextInput
                    value=""
                    aria-label="Invalid library name sample"
                    aria-invalid="true"
                    placeholder="Invalid value"
                  />
                </FloatingValidationMessage>
              </div>
              <div class="component-sample">
                {@render componentLabel('FloatingValidationMessage: above-right')}
                <div class="flex justify-end pt-12">
                  <FloatingValidationMessage message="Failed to save. Please try again." placement="above-right">
                    <Button text="Save Changes" variant="accent" />
                  </FloatingValidationMessage>
                </div>
              </div>
              <div class="component-sample">
                {@render componentLabel('FolderInput')}
                <FolderInput
                  bind:value={folderInputValue}
                  buttonText="Browse library"
                  ariaLabel="Browse library sample"
                  disabled
                />
              </div>
              <div class="component-sample">
                {@render componentLabel('NumericStepperInput')}
                <NumericStepperInput
                  bind:value={fontSizeStepperValue}
                  min={8}
                  max={32}
                  helperText="px"
                  aria-label="Font size stepper input"
                />
              </div>
              <div class="component-sample">
                {@render componentLabel('NumericStepperInput')}
                <NumericStepperInput
                  bind:value={minLinesStepperValue}
                  min={8}
                  max={24}
                  helperText="lines"
                  aria-label="Minimum lines stepper input"
                />
              </div>
              <div class="component-sample">
                {@render componentLabel('ToggleButton')}
                <ToggleButton
                  pressed={togglePressed}
                  testId="test-screen-toggle-text-button"
                  onclick={() => {
                    togglePressed = !togglePressed
                  }}
                />
              </div>
              <div class="component-sample">
                {@render componentLabel('ToggleButton: disabled')}
                <ToggleButton
                  pressed={false}
                  disabled
                  testId="test-screen-disabled-toggle-text-button"
                />
              </div>
            </div>
          </div>
        </CardSurface>
      </div>

      <div class="component-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle(
              'Message Rows',
              'Warnings, validation errors, and the irreversible-action warning box.'
            )}

            <div class="stack">
              <div class="component-sample">
                {@render componentLabel('MessageRow: warning')}
                <MessageRow text="Review this value before saving." variant="warning" />
              </div>
              <div class="component-sample">
                {@render componentLabel('MessageRow: danger')}
                <MessageRow text="Collection name is required." variant="danger" />
              </div>
              <div class="component-sample">
                {@render componentLabel('WarningBox')}
                <WarningBox
                  title="This cannot be undone"
                  description="This collection and everything inside it will be permanently deleted, including completed and archived prompts."
                />
              </div>
            </div>
          </div>
        </CardSurface>
      </div>

      <div class="component-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle('ProgressBar', 'Status text, percentage, and optional detail text.')}

            <div class="stack">
              <ProgressBar
                value={progressBarValue}
                label={progressBarValue === 100 ? 'Download complete' : 'Downloading update…'}
                detail="Sample download progress"
                data-testid="test-screen-progress-bar"
              />
              <div class="variant-controls">
                <Button
                  text="Advance 10%"
                  onclick={() => {
                    progressBarValue = Math.min(100, progressBarValue + 10)
                  }}
                />
                <Button
                  text="Reset"
                  appearance="outline"
                  onclick={() => {
                    progressBarValue = 0
                  }}
                />
              </div>
              <ProgressBar value={0} label="Waiting to start" />
              <ProgressBar value={100} label="Complete" detail="All files downloaded." />
            </div>
          </div>
        </CardSurface>
      </div>

      <div class="component-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle('Title', 'Page, small, card, and dialog title variants, and the draggable title.')}

            <div class="stack">
              <Title title="Title: Page title" />
              <Title title="Title: Small title" variant="small" />
              <Title title="Title: Card title" variant="card" />
              <Title title="Title: Dialog title" variant="dialog" />
              <div class="variant-controls">
                <DraggableTitle title="DraggableTitle: Dialog title" />
              </div>
            </div>
          </div>
        </CardSurface>
      </div>

      <div class="component-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle('Dialogs', 'Error and confirmation dialogs.')}

            <div class="component-sample-grid">
              <div class="component-sample">
                {@render componentLabel('ErrorDialog')}
                <Button
                  icon={AlertCircle}
                  text="Open ErrorDialog"
                  variant="accent"
                  onclick={() => {
                    ErrorDialogOpen = true
                  }}
                />
              </div>
              <div class="component-sample">
                {@render componentLabel('ConfirmationDialog')}
                <Button
                  icon={Trash2}
                  text="Open ConfirmationDialog"
                  onclick={() => {
                    ConfirmationDialogOpen = true
                  }}
                />
              </div>
              <div class="component-sample">
                {@render componentLabel('ConfirmationDialog: typed confirmation')}
                <Button
                  icon={Trash2}
                  text="Open typed ConfirmationDialog"
                  onclick={() => {
                    typedConfirmationDialogOpen = true
                  }}
                />
              </div>
            </div>
          </div>
        </CardSurface>
      </div>

      <!-- Interactive Popup sample covers viewport and element anchoring with live modality. -->
      <div class="component-section">
        <CardSurface>
          <div
            bind:this={popupAnchor}
            class="component-section-content min-h-[360px]"
            data-testid="test-screen-popup-anchor"
          >
            {@render componentTitle('Popup', 'Bottom-left placement with optional interaction blocking.')}
            <Button
              text="Open Popup"
              testId="test-screen-open-popup"
              onclick={() => {
                popupAnchored = false
                popupBackdrop = false
                popupCloseDisabled = false
                popupOpen = true
              }}
            />
            <Button
              text="Open Anchored Popup"
              testId="test-screen-open-anchored-popup"
              onclick={() => {
                popupAnchored = true
                popupBackdrop = false
                popupCloseDisabled = false
                popupOpen = true
              }}
            />
          </div>
        </CardSurface>
      </div>

      <div class="component-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle('IconButton', 'Every icon-only variant and size.')}

            <div class="button-matrix">
              {#each IconButtonBaseVariants as baseVariant (baseVariant)}
                {#each IconButtonHoverVariants as hoverVariant (hoverVariant)}
                  <div class="variant-row">
                    <span class="text-sm">IconButton: {baseVariant} / {hoverVariant}</span>
                    <div class="variant-controls icon-only-controls">
                      {#each IconButtonSizes as size (size)}
                        <div class="icon-only-sample" data-fill-size={size === 'sidebar-rail'}>
                          <IconButton
                            icon={Settings}
                            label={`${baseVariant} ${hoverVariant} ${size}`}
                            {baseVariant}
                            {hoverVariant}
                            {size}
                            title={`${baseVariant} ${hoverVariant} ${size}`}
                          />
                        </div>
                      {/each}
                    </div>
                  </div>
                {/each}
              {/each}
              <div class="variant-row">
                <span class="text-sm">IconButton: outline appearance</span>
                <div class="variant-controls icon-only-controls">
                  {#each IconButtonSizes as size (size)}
                    <div class="icon-only-sample" data-fill-size={size === 'sidebar-rail'}>
                      <IconButton
                        icon={Settings}
                        label={`outline ${size}`}
                        appearance="outline"
                        {size}
                        title={`outline ${size}`}
                      />
                    </div>
                  {/each}
                </div>
              </div>
            </div>
          </div>
        </CardSurface>
      </div>

      <div class="component-section" data-testid="accordion-demo-section">
        <CardSurface>
          <div class="component-section-content">
            {@render componentTitle(
              'Accordion',
              'Expandable groups with resizable proportional sections.'
            )}

            <div class="accordion-demo-shell">
              <Accordion
                persistenceId={TEST_ACCORDION_PERSISTENCE_ID}
                testId="test-screen-accordion"
              >
                <AccordionSection
                  id="research"
                  label="RESEARCH"
                  icon={Search}
                  count={8}
                >
                  <div class="accordion-demo-content">
                    {#each researchAccordionItems as item (item)}
                      <div class="accordion-demo-row text-sm">{item}</div>
                    {/each}
                  </div>
                </AccordionSection>

                <AccordionSection
                  id="active"
                  label="ACTIVE"
                  icon={ListTodo}
                  count={20}
                >
                  <div class="accordion-demo-content">
                    {#each activeAccordionItems as item (item)}
                      <div class="accordion-demo-row text-sm">{item}</div>
                    {/each}
                  </div>
                </AccordionSection>

                <AccordionSection
                  id="completed"
                  label="COMPLETED"
                  icon={CircleCheckBig}
                  count={5}
                  minimumExpandedContentHeightPx={100}
                >
                  <div class="accordion-demo-content">
                    {#each completedAccordionItems as item (item)}
                      <div class="accordion-demo-row text-sm">{item}</div>
                    {/each}
                  </div>
                </AccordionSection>
              </Accordion>
            </div>
          </div>
        </CardSurface>
      </div>
    </section>
  </div>

  {#if testLoadingOverlayActive}
    <LoadingOverlay testId="test-screen-loading-overlay" message="LoadingOverlay" />
  {/if}
</div>

<ErrorDialog
  bind:open={ErrorDialogOpen}
  title="Library error"
  description="The selected folder did not load."
  errorText={errorDialogText}
/>

<ConfirmationDialog
  bind:open={ConfirmationDialogOpen}
  title="Delete Task"
  description="Are you sure you want to permanently delete this task?"
  confirmText="Delete"
  onconfirm={() => {
    ConfirmationDialogOpen = false
  }}
/>

<ConfirmationDialog
  bind:open={typedConfirmationDialogOpen}
  title="Delete Collection"
  subtitle="Product Work"
  description="This collection and everything inside it will be permanently deleted, including completed and archived tasks."
  typedConfirmationAction="delete this collection"
  confirmText="Delete collection"
  onconfirm={() => {
    typedConfirmationDialogOpen = false
  }}
/>

<!-- Popup controls stay reachable while the surrounding application is blocked. -->
<Popup
  bind:open={popupOpen}
  title="Popup example"
  backdrop={popupBackdrop}
  closeDisabled={popupCloseDisabled}
  closeOnOutsideClick
  placement="bottom-left"
  anchor={popupAnchored ? popupAnchor : undefined}
  offsetX={58}
  offsetY={10}
  class="flex w-[338px] flex-col gap-2 p-4"
  testId="test-screen-popup"
>
  {#snippet children(closePopup)}
    <div class="flex items-center justify-between gap-2">
      <Title title="Popup example" variant="dialog" />
      <IconButton
        icon={X}
        label="Close popup"
        disabled={popupCloseDisabled}
        onclick={closePopup}
      />
    </div>
    <Button
      text={popupBackdrop ? 'Disable backdrop' : 'Enable backdrop'}
      testId="test-screen-popup-toggle-backdrop"
      onclick={() => { popupBackdrop = !popupBackdrop }}
    />
    <Button
      text={popupCloseDisabled ? 'Enable closing' : 'Disable closing'}
      testId="test-screen-popup-toggle-closing"
      onclick={() => { popupCloseDisabled = !popupCloseDisabled }}
    />
    <TextInput
      aria-label="Popup text"
      data-testid="test-screen-popup-input"
    />
    <DropdownPopupSimple label="Popup menu" items={collectionDropdownItems} testId="test-screen-popup-menu">
      {#snippet trigger({ triggerAction, toggle, ariaHaspopup, ariaExpanded })}
        <IconButton
          icon={MoreHorizontal}
          label="Popup menu"
          buttonAction={triggerAction}
          {ariaHaspopup}
          {ariaExpanded}
          onclick={toggle}
        />
      {/snippet}
    </DropdownPopupSimple>
    <Button
      text="Close from parent"
      testId="test-screen-popup-parent-close"
      onclick={() => { popupOpen = false }}
    />
  {/snippet}
</Popup>

<style>
  .test-screen-shell {
    background: var(--background);
    color: var(--ui-normal-text);
    height: 100%;
    min-height: 0;
    min-width: 0;
    overflow: auto;
    position: relative;
    width: 100%;
  }

  .test-screen-content {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-height: 100%;
    padding: 16px;
    width: 100%;
  }

  .test-screen-header {
    align-items: flex-start;
    border-bottom: 1px solid var(--ui-neutral-muted-border);
    display: flex;
    gap: 16px;
    justify-content: space-between;
    padding-bottom: 16px;
  }

  .component-grid {
    align-items: start;
    display: grid;
    gap: 16px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .component-section,
  .sample-card {
    min-width: 0;
  }

  .accordion-demo-shell {
    border: 1px solid var(--ui-neutral-muted-border);
    height: 560px;
    min-height: 0;
  }

  .accordion-demo-shell :global(.cthulhuUiAccordion) {
    height: 100%;
  }

  .accordion-demo-content {
    display: grid;
  }

  .accordion-demo-row {
    border-bottom: 1px solid var(--ui-neutral-muted-border);
    color: var(--ui-hoverable-text);
    padding: 8px 16px 8px 58px;
  }

  .test-screen-title-block,
  .component-title-block,
  .component-sample {
    display: grid;
    gap: 6px;
    min-width: 0;
  }

  .component-section-content,
  .sample-card-content {
    display: grid;
    gap: 12px;
    min-width: 0;
    padding: 16px;
  }

  .component-title-description {
    color: var(--ui-muted-text);
    min-width: 0;
  }

  .component-sample-label {
    color: var(--ui-muted-text);
    font-weight: var(--font-weight-semibold);
  }

  .variant-grid,
  .component-sample-grid {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(auto-fit, minmax(192px, 1fr));
  }

  .sample-title,
  .variant-row > span {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .button-matrix,
  .stack,
  .form-grid {
    display: grid;
    gap: 12px;
    min-width: 0;
  }

  .variant-row {
    align-items: center;
    border: 1px solid var(--ui-neutral-muted-border);
    border-radius: var(--cthulhu-ui-radius-control);
    display: grid;
    gap: 12px;
    grid-template-columns: 192px minmax(0, 1fr);
    min-width: 0;
    padding: 12px;
  }

  .variant-controls {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    min-width: 0;
  }

  .icon-only-controls {
    align-items: stretch;
  }

  .icon-only-sample {
    align-items: center;
    display: inline-flex;
    justify-content: center;
    min-height: 36px;
    min-width: 36px;
  }

  .icon-only-sample[data-fill-size='true'] {
    height: 44px;
  }

  .form-grid {
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  }

  .validation-sample {
    min-width: 0;
    padding-bottom: 34px;
  }

  @media (max-width: 1400px) {
    .component-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 900px) {
    .component-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 768px) {
    .test-screen-header,
    .variant-row {
      grid-template-columns: 1fr;
    }

    .test-screen-header {
      flex-direction: column;
    }
  }
</style>

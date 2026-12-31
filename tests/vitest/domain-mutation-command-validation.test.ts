import { PromptWorkflowStatus } from '@shared/domain/prompt-workflow/PromptWorkflow'
import { describe, expect, it } from 'vitest'
import {
  parseCreateCategoryDomainCommand,
  parseDeleteCategoryDomainCommand,
  parseMoveCategoryDomainCommand,
  parseSaveCategoriesDomainCommand,
  parseUpdateCategoryDetailsDomainCommand
} from '@shared/domain/category/CategoryDomainMutations'
import {
  parseCreatePromptDomainCommand,
  parseCreatePromptWorkflowDomainCommand,
  parseDeleteMarkdownContentDomainCommand,
  parseUpdatePromptDomainCommand,
  parseUpdatePromptWorkflowDomainCommand
} from '@shared/domain/markdown-content/MarkdownContentDomainMutations'
import {
  parseCreatePromptCollectionDomainCommand,
  parseDeletePromptCollectionDomainCommand,
  parseMovePromptCollectionDomainCommand,
  parseRenamePromptCollectionDomainCommand
} from '@shared/domain/prompt-collection/PromptCollectionDomainMutations'
import { parseSetPromptLocationDomainCommand } from '@shared/domain/prompt/PromptDomainMutations'
import { PromptStatus, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import { parseSetSystemSettingsDomainCommand } from '@shared/domain/settings/SystemSettingsDomainMutations'
import { DEFAULT_SYSTEM_SETTINGS } from '@shared/domain/settings/SystemSettings'

describe('domain mutation command validation', () => {
  it('accepts a collection rename command and rejects legacy payload fields', () => {
    /** Valid collection rename command containing domain intent only. */
    const command = { promptCollectionId: 'root', displayName: 'Renamed Root' }
    expect(parseRenamePromptCollectionDomainCommand(command)).toEqual(command)
    expect(
      parseRenamePromptCollectionDomainCommand({
        ...command,
        promptCollection: { id: 'legacy', expectedRevision: 1 }
      })
    ).toBeNull()
  })

  it('accepts collection creation and reorder commands', () => {
    /** Valid collection creation command carrying stable intent only. */
    const createCommand = {
      libraryId: 'library',
      projectId: 'project',
      promptCollectionId: 'root',
      displayName: 'Root',
      previousEntryId: null,
      kind: 'prompt' as const
    }
    /** Valid collection reorder command carrying its requested predecessor. */
    const moveCommand = {
      libraryId: 'library',
      promptCollectionId: 'root',
      previousEntryId: 'sibling'
    }
    expect(parseCreatePromptCollectionDomainCommand(createCommand)).toEqual(createCommand)
    expect(parseMovePromptCollectionDomainCommand(moveCommand)).toEqual(moveCommand)
  })

  it('accepts root and markdown deletion commands and rejects legacy entity payloads', () => {
    /** Valid root deletion command carrying only library ownership intent. */
    const rootCommand = { libraryId: 'library', promptCollectionId: 'root' }
    /** Valid prompt or workflow deletion command carrying its exact owner. */
    const contentCommand = {
      libraryId: 'library',
      promptCollectionId: 'root',
      contentId: 'content'
    }
    expect(parseDeletePromptCollectionDomainCommand(rootCommand)).toEqual(rootCommand)
    expect(parseDeleteMarkdownContentDomainCommand(contentCommand)).toEqual(contentCommand)
    expect(
      parseDeletePromptCollectionDomainCommand({
        ...rootCommand,
        library: { id: 'legacy', expectedRevision: 1 }
      })
    ).toBeNull()
    expect(
      parseDeleteMarkdownContentDomainCommand({
        ...contentCommand,
        content: { id: 'legacy', expectedRevision: 1 }
      })
    ).toBeNull()
  })

  it('accepts a valid category creation command', () => {
    /** Valid creation command carrying only stable domain intent. */
    const command = {
      categoryId: 'category',
      promptCollectionId: 'root',
      displayName: 'Category',
      shortDescription: null,
      initialPromptText: 'Category guidance.'
    }
    expect(parseCreateCategoryDomainCommand(command)).toEqual(command)
    expect(parseCreateCategoryDomainCommand({ ...command, initialPromptText: '' })).toEqual({
      ...command,
      initialPromptText: ''
    })
    expect(
      parseCreateCategoryDomainCommand({
        categoryId: 'category',
        promptCollectionId: 'root',
        displayName: 'Category',
        shortDescription: null
      })
    ).toBeNull()
    expect(parseCreateCategoryDomainCommand({ ...command, initialPromptText: 1 })).toBeNull()
  })

  it('accepts complete category management commands and rejects loose drafts', () => {
    /** Valid atomic retained-set command containing two complete category values. */
    const command = {
      libraryId: 'library',
      promptCollectionId: 'root',
      categories: [
        {
          id: 'category-a',
          displayName: 'Category A',
          shortDescription: null,
          initialPromptText: 'Guidance.'
        },
        {
          id: 'category-b',
          displayName: 'Category B',
          shortDescription: 'Summary.',
          initialPromptText: ''
        }
      ],
      modifiedAt: '2026-09-11T00:00:00Z'
    }
    expect(parseSaveCategoriesDomainCommand(command)).toEqual(command)
    expect(
      parseSaveCategoriesDomainCommand({
        ...command,
        categories: [{ id: 'category-a', displayName: 'Category A' }]
      })
    ).toBeNull()
    expect(parseSaveCategoriesDomainCommand({ ...command, legacyDrafts: [] })).toBeNull()
    expect(parseSaveCategoriesDomainCommand({ ...command, modifiedAt: 'timestamp' })).toBeNull()
  })

  it('accepts category-details and reorder commands', () => {
    /** Valid category-details command. */
    const detailsCommand = {
      categoryId: 'category',
      displayName: 'Renamed',
      shortDescription: 'Short summary.'
    }
    /** Valid category reorder command. */
    const moveCommand = {
      promptCollectionId: 'root',
      categoryId: 'category',
      statusFolderId: PromptStatusFolderId.Active,
      previousCategoryId: null
    }
    expect(parseUpdateCategoryDetailsDomainCommand(detailsCommand)).toEqual(detailsCommand)
    expect(parseMoveCategoryDomainCommand(moveCommand)).toEqual(moveCommand)
  })

  it('accepts prompt and workflow creation commands with exact timestamps', () => {
    /** Shared valid creation timestamp. */
    const createdAt = '2026-08-30T12:00:00Z'
    /** Valid prompt creation command with ordered workflow references. */
    const promptCommand = {
      statusFolderId: PromptStatusFolderId.Active,
      promptCollectionId: 'prompts',
      contentId: 'prompt',
      title: '',
      fallbackTitle: 'New Task',
      promptText: '',
      createdAt,
      categoryId: null,
      previousEntryId: null,
      workflows: [{ id: 'workflow' }]
    }
    /** Valid workflow creation command without prompt-only fields. */
    const workflowCommand = {
      promptCollectionId: 'workflows',
      contentId: 'workflow',
      title: '',
      fallbackTitle: 'New Workflow',
      workflowText: '',
      createdAt,
      categoryId: null,
      previousEntryId: null
    }
    expect(parseCreatePromptDomainCommand(promptCommand)).toEqual(promptCommand)
    expect(parseCreatePromptWorkflowDomainCommand(workflowCommand)).toEqual(workflowCommand)
    expect(parseCreatePromptDomainCommand({ ...promptCommand, createdAt: 'invalid' })).toBeNull()
    /** Workflow command lacking the required explicit nullable category placement. */
    const { categoryId: _categoryId, ...workflowWithoutCategory } = workflowCommand
    expect(parseCreatePromptWorkflowDomainCommand(workflowWithoutCategory)).toBeNull()
    expect(
      parseCreatePromptWorkflowDomainCommand({ ...workflowCommand, status: PromptStatus.Todo })
    ).toBeNull()
    expect(
      parseCreatePromptDomainCommand({ ...promptCommand, workflows: ['workflow'] })
    ).toBeNull()
  })

  it('accepts a prompt-status command and rejects redundant entity payloads', () => {
    /** Valid prompt-status command carrying domain intent only. */
    const command = {
      kind: 'prompt',
      sourcePromptCollectionId: 'source-prompts',
      promptId: 'prompt',
      location: { promptCollectionId: 'destination-prompts', categoryId: null, previousEntryId: null, status: PromptStatus.Completed },
      modifiedAt: '2026-08-30T12:00:00Z'
    }
    expect(parseSetPromptLocationDomainCommand(command)).toEqual(command)
    expect(parseSetPromptLocationDomainCommand({ ...command, prompt: { id: 'legacy' } })).toBeNull()
  })

  it.each([PromptWorkflowStatus.Active, PromptWorkflowStatus.Archived])('accepts workflow location status %s', (status) => {
    /** Valid workflow location command sent through the same channel as prompts. */
    const command = {
      kind: 'workflow',
      sourcePromptCollectionId: 'source',
      promptId: 'content',
      location: { promptCollectionId: 'destination', categoryId: null, previousEntryId: null, status },
      modifiedAt: '2026-08-30T12:00:00Z'
    }
    expect(parseSetPromptLocationDomainCommand(command)).toEqual(command)
  })

  it.each([
    ['workflow', PromptStatus.Todo],
    ['workflow', PromptStatus.InProgress],
    ['workflow', PromptStatus.Backlog],
    ['workflow', PromptStatus.Completed],
    ['prompt', PromptWorkflowStatus.Active]
  ])('rejects %s location status %s', (kind, status) => {
    expect(parseSetPromptLocationDomainCommand({
      kind,
      sourcePromptCollectionId: 'source',
      promptId: 'content',
      location: { promptCollectionId: 'destination', categoryId: null, previousEntryId: null, status },
      modifiedAt: '2026-08-30T12:00:00Z'
    })).toBeNull()
  })

  it('accepts exact prompt and workflow update commands', () => {
    /** Valid prompt replacement command with explicit workflow selection. */
    const promptCommand = {
      contentId: 'prompt',
      title: 'Prompt',
      fallbackTitle: '',
      modifiedAt: '2026-08-30T12:00:00Z',
      promptText: 'Updated prompt.',
      workflows: [{ id: 'workflow' }]
    }
    /** Valid workflow replacement command without prompt-only fields. */
    const workflowCommand = {
      contentId: 'workflow',
      title: 'Workflow',
      fallbackTitle: '',
      modifiedAt: '2026-08-30T12:00:00Z',
      workflowText: 'Updated workflow.'
    }
    expect(parseUpdatePromptDomainCommand(promptCommand)).toEqual(promptCommand)
    expect(parseUpdatePromptWorkflowDomainCommand(workflowCommand)).toEqual(workflowCommand)
    /** Valid five-field prompt command used to expose unknown sixth-field acceptance. */
    const { workflows: _workflows, ...promptWithoutWorkflows } = promptCommand
    expect(
      parseUpdatePromptDomainCommand({ ...promptWithoutWorkflows, status: PromptStatus.Todo })
    ).toBeNull()
    expect(
      parseUpdatePromptWorkflowDomainCommand({
        ...workflowCommand,
        modifiedAt: '2026-08-30T12:00:00.000Z'
      })
    ).toBeNull()
  })

  it('accepts only one validated preference for one known provider', () => {
    const toggle = { providerId: 'claude', enabled: false }
    const options = { providerId: 'codex', launchOptions: { launchArguments: '--profile work', environment: [] } }
    expect(parseSetSystemSettingsDomainCommand(toggle)).toEqual(toggle)
    expect(parseSetSystemSettingsDomainCommand(options)).toEqual(options)
    for (const invalid of [
      { ...toggle, providerId: 'other' }, { ...toggle, enabled: 1 }, { ...toggle, promptFontSize: 20 },
      { ...options, enabled: false }, { ...options, providerId: 'other' }, { providerId: 'codex' }
    ]) {
      expect(parseSetSystemSettingsDomainCommand(invalid)).toBeNull()
    }
    for (const launchOptions of [
      { launchArguments: 1, environment: [] },
      { launchArguments: '--config=check_for_update_on_startup=true', environment: [] },
      { launchArguments: '', environment: [{ name: 'X', value: 1 }] },
      { launchArguments: '', environment: [{ name: 'X', value: '', extra: true }] }
    ]) {
      expect(parseSetSystemSettingsDomainCommand({ providerId: 'codex', launchOptions })).toBeNull()
    }
  })

  it('accepts complete finite form values and rejects provider fields in autosaves', () => {
    const command = {
      promptFontSize: 18,
      promptEditorMinLines: 3,
      promptEditorMaxLines: 30,
      attachedNoteReservedLines: 10,
      showLineNumbers: false,
      /** Default creation focus included in the complete settings record. */
      newPromptFocus: 'editor' as const,
      /** Automatic updates default to enabled in complete settings records. */
      automaticUpdates: true,
      updateChannel: 'stable'
    }
    expect(parseSetSystemSettingsDomainCommand(command)).toEqual(command)
    expect(parseSetSystemSettingsDomainCommand(DEFAULT_SYSTEM_SETTINGS)).toBeNull()
    expect(parseSetSystemSettingsDomainCommand({ ...command, providerEnabled: DEFAULT_SYSTEM_SETTINGS.providerEnabled })).toBeNull()
    expect(parseSetSystemSettingsDomainCommand({ ...command, providerLaunchOptions: DEFAULT_SYSTEM_SETTINGS.providerLaunchOptions })).toBeNull()
    expect(parseSetSystemSettingsDomainCommand({ ...command, promptFontSize: NaN })).toBeNull()
    expect(parseSetSystemSettingsDomainCommand({ ...command, legacy: true })).toBeNull()
    expect(parseSetSystemSettingsDomainCommand({ ...command, newPromptFocus: 'title' })).toEqual({
      ...command,
      newPromptFocus: 'title'
    })
    expect(parseSetSystemSettingsDomainCommand({ ...command, newPromptFocus: 'invalid' })).toBeNull()
    expect(parseSetSystemSettingsDomainCommand({ ...command, automaticUpdates: false })).toEqual({
      ...command,
      automaticUpdates: false
    })
    expect(parseSetSystemSettingsDomainCommand({ ...command, automaticUpdates: undefined })).toBeNull()
    expect(parseSetSystemSettingsDomainCommand({ ...command, automaticUpdates: 'false' })).toBeNull()
    expect(parseSetSystemSettingsDomainCommand({ ...command, updateChannel: 'prerelease' })).toEqual({
      ...command,
      updateChannel: 'prerelease'
    })
    expect(parseSetSystemSettingsDomainCommand({ ...command, updateChannel: 'beta' })).toBeNull()
  })

  it('rejects extra location command fields', () => {
    /** Complete location command with an unsupported extra field. */
    const command = {
      extra: true,
      kind: 'prompt',
      sourcePromptCollectionId: 'source',
      promptId: 'prompt',
      location: { promptCollectionId: 'destination', categoryId: null, previousEntryId: null, status: PromptStatus.Todo },
      modifiedAt: '2026-08-30T12:00:00Z'
    }
    expect(parseSetPromptLocationDomainCommand(command)).toBeNull()
  })

  it('accepts a valid category deletion command', () => {
    /** Valid category command colocated with its shared planner. */
    const command = {
      categoryId: 'category',
      promptCollectionId: 'root',
      libraryId: 'library',
      modifiedAt: '2026-08-30T12:00:00Z'
    }
    expect(parseDeleteCategoryDomainCommand(command)).toEqual(command)
    expect(parseDeleteCategoryDomainCommand({ ...command, modifiedAt: 'timestamp' })).toBeNull()
  })

  it('rejects extra category deletion fields', () => {
    /** Category command containing an unrecognized legacy payload field. */
    const command = {
      categoryId: 'category',
      promptCollectionId: 'root',
      libraryId: 'library',
      modifiedAt: '2026-08-30T12:00:00Z',
      category: { id: 'legacy' }
    }
    expect(parseDeleteCategoryDomainCommand(command)).toBeNull()
  })
})

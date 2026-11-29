import { createDeterministicId } from './FixtureIds'
import { samplePrompts, heightTestPrompts } from './TestData'
import { resolvePromptTitleUpdate } from '@shared/domain/prompt/promptFallbackTitle'
import { type PromptCollectionSettings } from '@shared/domain/prompt-collection/PromptCollection'
import {
  getContentStatusFolders,
  getPromptStatusFolderDefinition,
  isFinalPromptStatus,
  PromptStatus,
  type PromptPersisted,
  type PromptTemplateReference
} from '@shared/domain/prompt/Prompt'
import { PromptTemplateStatus, type PromptTemplatePersisted } from '@shared/domain/prompt-template/PromptTemplate'
import {
  VIRTUAL_FIND_FIRST_PROMPT_INDEX,
  VIRTUAL_FIND_LAST_PROMPT_INDEX,
  VIRTUAL_FIND_MARKER,
  virtualFindPromptId
} from '../helpers/VirtualFindTestConstants'

const createPromptCollectionInfo = (
  displayName: string,
  collectionId: string,
  kind: 'prompt' | 'template' = 'prompt'
) => {
  return { displayName, collectionId, kind }
}

/** Returns the CategoryOrder path for one prompt or template status folder. */
const getPromptCollectionCategoryOrderPath = (folderPath: string): string =>
  `${folderPath}/_CategoryOrder.json`


/** Builds root category groups while preserving configured fixture order. */
const categoryOrderFile = (
  kind: 'prompt' | 'template',
  contents: Array<{
    id: string
    title?: string
    fallbackTitle?: string
    category?: string
  }>
) => {
  /** Stable configured category IDs emitted after Uncategorized. */
  const categoryIds = [
    ...new Set(
      contents.flatMap((content) =>
        content.category === undefined ? [] : [content.category]
      )
    )
  ]
  return {
    categories: [
      {
        categoryId: null,
        entries: contents
          .filter((content) => content.category === undefined)
          .map((content) => ({ kind, id: content.id }))
      },
      ...categoryIds.map((categoryId) => ({
        categoryId,
        entries: contents
          .filter((content) => content.category === categoryId)
          .map((content) => ({ kind, id: content.id }))
      }))
    ]
  }
}

/**
 * Configuration for creating a prompt collection
 */
export interface PromptCollectionConfig {
  folderName: string
  displayName: string
  promptCollectionId?: string
  collectionSettings?: Partial<PromptCollectionSettings>
  prompts?: Array<{
    id: string
    title?: string
    fallbackTitle?: string
    promptText: string
    createdAt?: string
    modifiedAt?: string
    status?: PromptStatus
    finalizedAt?: string
    templates?: PromptTemplateReference[] | null
    category?: string
  }>
}

/** Template content owned by a fixture collection or category. */
export interface PromptTemplateFixture {
  id: string
  title?: string
  fallbackTitle?: string
  templateText: string
  createdAt?: string
  category?: string
}

/** Category fixture owned directly by a template collection. */
export interface PromptTemplateCategoryConfig {
  categoryName: string
  displayName: string
  categoryId?: string
  description?: string
  templates?: PromptTemplateFixture[]
}

/** prompt-template collection fixture. */
export interface PromptTemplateCollectionConfig {
  folderName: string
  displayName: string
  collectionId?: string
  description?: string
  categories?: PromptTemplateCategoryConfig[]
  templates?: PromptTemplateFixture[]
}

/** Task-prompt input accepted by workspace fixture builders. */
type PromptFixture = NonNullable<PromptCollectionConfig['prompts']>[number]

const addPromptCollectionSettingsFiles = (
  structure: Record<string, string | null>,
  folderPath: string,
  collection: PromptCollectionConfig
): void => {
  const description = collection.collectionSettings?.collectionDescription
  if (description != null) structure[`${folderPath}/_CollectionInfo/Description.md`] = description
}

function createSinglePromptCollectionsFromPromptCollection(
  promptsCollection: Record<string, PromptFixture>
): PromptCollectionConfig[] {
  return Object.values(promptsCollection).map((prompt) => {
    const safeTitle = prompt.title?.trim() ?? ''
    const sanitizedTitle = safeTitle.replace(/[^A-Za-z0-9]/g, '')
    const folderName = sanitizedTitle || prompt.id

    return {
      folderName,
      displayName: safeTitle || prompt.id,
      prompts: [{ ...prompt }]
    }
  })
}

/**
 * Options for workspace creation
 */
interface WorkspaceOptions {
  settings?: { workspaceId?: string; workspaceName?: string }
}

const DEFAULT_PROMPT_TIMESTAMP = '2023-01-01T00:00:00.000Z'

const normalizePrompts = (prompts: PromptFixture[] | undefined) => {
  const normalized: Array<PromptFixture & { title: string; fallbackTitle: string }> = []

  for (const prompt of prompts ?? []) {
    const title = typeof prompt.title === 'string' ? prompt.title : ''
    const promptTitleFields = resolvePromptTitleUpdate({
      prompts: normalized,
      promptId: prompt.id,
      currentFallbackTitle: prompt.fallbackTitle,
      nextTitle: title
    })

    normalized.push({
      ...prompt,
      ...promptTitleFields,
      createdAt: prompt.createdAt ?? DEFAULT_PROMPT_TIMESTAMP
    })
  }

  return normalized
}

const createPromptRecords = (
  folderPath: string,
  prompts: Array<PromptFixture & { title: string; fallbackTitle: string }>
): Record<string, string> => {
  const records: Record<string, string> = {}

  for (const prompt of prompts) {
    const promptData: PromptPersisted = {
      id: prompt.id,
      title: prompt.title ?? '',
      fallbackTitle: prompt.fallbackTitle ?? '',
      createdAt: prompt.createdAt ?? DEFAULT_PROMPT_TIMESTAMP,
      modifiedAt: prompt.modifiedAt ?? new Date().toISOString(),
      status: prompt.status ?? PromptStatus.Todo,
      promptText: prompt.promptText,
      ...(prompt.templates !== undefined ? { templates: prompt.templates } : {}),
      ...(prompt.category !== undefined ? { category: prompt.category } : {}),
      ...(isFinalPromptStatus(prompt.status ?? PromptStatus.Todo) && prompt.finalizedAt
        ? { finalizedAt: prompt.finalizedAt }
        : {})
    }
    records[`${folderPath}/${prompt.id}.prompt.json`] = JSON.stringify(promptData)
  }

  return records
}

/**
 * Complete test scenarios with collections and prompts
 */
const workspaceScenarios = {
  populated: {
    description: 'Workspace with sample prompts for integration testing',
    examplesCollection: {
      folderName: 'Examples',
      displayName: 'Example Prompts',
      prompts: [samplePrompts.simple]
    },
    developmentCollection: {
      folderName: 'Development',
      displayName: 'Development Tools',
      prompts: [
        {
          id: 'dev-1',
          title: 'Code Review',
          promptText: 'Please review this code for best practices',
          createdAt: '2023-01-02T12:00:00.000Z'
        },
        {
          id: 'dev-2',
          title: 'Bug Analysis',
          promptText: 'Analyze this bug and suggest fixes',
          createdAt: '2023-01-03T12:00:00.000Z'
        }
      ]
    }
  }
}

/**
 * Predefined workspace scenarios for common test cases
 */
export type WorkspaceScenario =
  | 'empty' // Truly empty (just directory)
  | 'minimal' // Basic workspace structure with settings
  | 'sample' // Workspace with Examples and Development prompt collections
  | 'height' // Workspace with collections for height tests
  | 'categories' // Workspace with a prompt collection containing one category
  | 'categories-ui' // Dedicated category screen rendering fixture
  | 'categories-controls' // Dedicated category two-prompt movement-control fixture
  | 'categories-single-level' // Dedicated single-level category fixture
  | 'virtual' // Workspace with collections for virtualization/overscan tests
  | 'long-wrapped-lines' // Workspace with wrapped prompts that overflow default estimations
  | 'virtual-placeholder' // Workspace with prompts tailored for placeholder hydration tests

export const DEFAULT_WORKSPACES: Record<
  Exclude<WorkspaceScenario, 'empty' | 'minimal'> | 'empty' | 'minimal',
  string
> = {
  empty: '/ws/empty',
  minimal: '/ws/minimal',
  sample: '/ws/sample',
  height: '/ws/height',
  categories: '/ws/categories',
  'categories-ui': '/ws/categories-ui',
  'categories-controls': '/ws/categories-controls',
  'categories-single-level': '/ws/categories-single-level',
  virtual: '/ws/virtual',
  'long-wrapped-lines': '/ws/long-wrapped-lines',
  'virtual-placeholder': '/ws/virtual-placeholder'
}

export function getWorkspacePath(scenario: WorkspaceScenario): string {
  return DEFAULT_WORKSPACES[scenario]
}

/**
 * Creates a basic workspace with minimal required structure
 *
 * @param workspacePath - The path where the workspace should be created
 * @param options - Optional configuration for the workspace
 * @returns The filesystem structure object
 */
function createBasicWorkspace(
  workspacePath: string,
  options: WorkspaceOptions = {}
): Record<string, string | null> {
  const { settings = {} } = options
  const workspaceId =
    typeof settings.workspaceId === 'string'
      ? settings.workspaceId
      : createDeterministicId(workspacePath)
  const workspaceName =
    typeof settings.workspaceName === 'string'
      ? settings.workspaceName
      : workspacePath.split('/').at(-1) ?? 'Workspace'

  const structure: Record<string, string | null> = {
    [`${workspacePath}/DefaultProject/ProjectInfo.json`]: JSON.stringify({
      id: createDeterministicId(`${workspacePath}:DefaultProject`), name: 'Default Project', abbreviation: 'DE'
    }),
    [`${workspacePath}/DefaultProject/Prompts`]: null,
    [`${workspacePath}/DefaultProject/Templates`]: null,
    [`${workspacePath}/workspace.json`]: JSON.stringify(
      { id: workspaceId, name: workspaceName },
      null,
      2
    )
  }

  return structure
}

/**
 * Creates a workspace with specified prompt collections
 *
 * @param workspacePath - The path where the workspace should be created
 * @param collectionConfigs - Array of collection configurations to create
 * @param workspaceOptions - Optional workspace configuration
 * @returns The filesystem structure object
 */
export function createWorkspaceWithCollections(
  workspacePath: string,
  collectionConfigs: PromptCollectionConfig[],
  workspaceOptions: WorkspaceOptions = {}
): Record<string, string | null> {
  // First create basic workspace
  const structure = createBasicWorkspace(workspacePath, workspaceOptions)

  // Add each collection
  for (const collection of collectionConfigs) {
    Object.assign(structure, addCollectionToWorkspace(workspacePath, collection))
  }

  return structure
}

export function createWorkspaceWithTemplateCollections(
  workspacePath: string,
  collectionConfigs: PromptTemplateCollectionConfig[]
): Record<string, string | null> {
  const structure = createBasicWorkspace(workspacePath)
  /** Creates one flat template root with its category fixtures. */
  const addCollection = (collection: PromptTemplateCollectionConfig): string => {
    const folderPath = `${workspacePath}/DefaultProject/Templates/${collection.folderName}`
    const collectionId =
      collection.collectionId ?? createDeterministicId(`${workspacePath}:template:${folderPath}`)
    /** Root-owned templates that remain Uncategorized. */
    const rootTemplates = collection.templates ?? []
    /** Category fixtures owned by this template root. */
    const categoryFixtures = (collection.categories ?? []).map((category) => ({
      categoryId:
        category.categoryId ??
        createDeterministicId(`${workspacePath}:template:${folderPath}/${category.categoryName}`),
      displayName: category.displayName,
      description: category.description ?? null,
      templates: category.templates ?? []
    }))

    structure[`${folderPath}/_CollectionInfo.json`] = JSON.stringify(
      createPromptCollectionInfo(collection.displayName, collectionId, 'template'),
      null,
      2
    )
    if (collection.description !== undefined) {
      structure[`${folderPath}/_CollectionInfo/Description.md`] = collection.description
    }
    structure[`${folderPath}/Categories`] = null
    for (const categoryFixture of categoryFixtures) {
      structure[
        `${folderPath}/Categories/${categoryFixture.displayName}.category.json`
      ] = JSON.stringify(
        {
          id: categoryFixture.categoryId,
          displayName: categoryFixture.displayName,
          shortDescription: null,
          description: categoryFixture.description
        },
        null,
        2
      )
    }
    /** Each template record carries its category ID. */
    const templates = [
      ...rootTemplates,
      ...categoryFixtures.flatMap((categoryFixture) =>
        categoryFixture.templates.map((template) => ({
          ...template,
          category: categoryFixture.categoryId
        }))
      )
    ]
    structure[getPromptCollectionCategoryOrderPath(`${folderPath}/Active`)] = JSON.stringify(
      {
        categories: [
          {
            categoryId: null,
            entries: rootTemplates.map((template) => ({ kind: 'template', id: template.id }))
          },
          ...categoryFixtures.map((categoryFixture) => ({
            categoryId: categoryFixture.categoryId,
            entries: categoryFixture.templates.map((template) => ({
              kind: 'template',
              id: template.id
            }))
          }))
        ]
      },
      null,
      2
    )

    for (const template of templates) {
      const title = template.title ?? ''
      const fallbackTitle = template.fallbackTitle ?? ''
      const templateData: PromptTemplatePersisted = {
        id: template.id,
        title,
        fallbackTitle,
        createdAt: template.createdAt ?? DEFAULT_PROMPT_TIMESTAMP,
        modifiedAt: new Date().toISOString(),
        templateText: template.templateText,
        status: PromptTemplateStatus.Active,
        ...(template.category !== undefined ? { category: template.category } : {})
      }
      structure[`${folderPath}/Active/${template.id}.template.json`] =
        JSON.stringify(templateData)
    }

    return collectionId
  }

  collectionConfigs.forEach(addCollection)

  return structure
}

/**
 * Creates a workspace using a predefined scenario
 *
 * @param workspacePath - The path where the workspace should be created
 * @param scenario - The predefined scenario to use
 * @returns The filesystem structure object
 */
export function setupWorkspaceScenario(
  workspacePath: string,
  scenario: WorkspaceScenario
): Record<string, string | null> {
  switch (scenario) {
    case 'empty':
      return { [`${workspacePath}`]: null }

    case 'minimal':
      return createBasicWorkspace(workspacePath)

    case 'sample':
      return createWorkspaceWithCollections(workspacePath, [
        { ...workspaceScenarios.populated.examplesCollection },
        { ...workspaceScenarios.populated.developmentCollection }
      ])

    case 'height': {
      const heightPromptCollections = createSinglePromptCollectionsFromPromptCollection(heightTestPrompts)
      return createWorkspaceWithCollections(workspacePath, heightPromptCollections)
    }

    case 'categories': {
      /** Category fixture owned directly by the Main collection. */
      const categoryId = createDeterministicId(`${workspacePath}:Main/Category`)
      const structure = createWorkspaceWithCollections(workspacePath, [
        {
          folderName: 'Main',
          displayName: 'Main',
          prompts: [
            {
              id: 'base-before',
              title: 'Base Before',
              promptText: 'Visible base prompt before the category.'
            },
            {
              id: 'base-after',
              title: 'Base After',
              promptText: 'Visible base prompt after the category.'
            },
            {
              id: 'category-prompt',
              title: 'Category Prompt',
              promptText: 'Prompt text from a categorized prompt.',
              category: categoryId
            }
          ]
        }
      ])
      structure[`${workspacePath}/DefaultProject/Prompts/Main/Categories/Category.category.json`] = JSON.stringify(
        { id: categoryId, displayName: 'Category', shortDescription: null, description: '' },
        null,
        2
      )

      return structure
    }

    case 'categories-ui': {
      /** Category IDs provide deterministic identities for category UI tests. */
      const primaryCategoryId = createDeterministicId(`${workspacePath}:Hierarchy/Primary`)
      const emptyCategoryId = createDeterministicId(`${workspacePath}:Hierarchy/Empty`)
      const structure = createWorkspaceWithCollections(workspacePath, [
        {
          folderName: 'Hierarchy',
          displayName: 'Hierarchy',
          collectionSettings: {
            collectionDescription: 'Root hierarchy collection description.'
          },
          prompts: [
            {
              id: 'categories-ui-root-before',
              title: 'Root Before',
              promptText: 'Root prompt before the categories.'
            },
            {
              id: 'categories-ui-root-after',
              title: 'Root After',
              promptText: 'Root prompt after the categories.'
            },
            {
              id: 'categories-ui-category-prompt',
              title: 'Category Prompt',
              promptText: 'Prompt text inside the category.',
              category: primaryCategoryId
            },
            {
              id: 'categories-ui-second-category-prompt',
              title: 'Second Category Prompt',
              promptText: 'Second prompt inside the category.',
              category: primaryCategoryId
            },
            {
              id: 'categories-ui-root-completed',
              title: 'Root Completed',
              promptText: 'Completed prompt directly inside the collection.',
              status: PromptStatus.Completed,
              finalizedAt: '2026-07-09T10:00:00.000Z'
            },
            {
              id: 'categories-ui-category-completed-1',
              title: 'Category Completed One',
              promptText: 'First completed prompt owned by the category.',
              status: PromptStatus.Completed,
              finalizedAt: '2026-07-09T11:00:00.000Z',
              category: primaryCategoryId
            },
            {
              id: 'categories-ui-category-completed-2',
              title: 'Category Completed Two',
              promptText: 'Second completed prompt owned by the category.',
              status: PromptStatus.Completed,
              finalizedAt: '2026-07-09T12:00:00.000Z',
              category: primaryCategoryId
            }
          ]
        },
        { folderName: 'EmptyRoot', displayName: 'Empty Root' }
      ])
      structure[`${workspacePath}/DefaultProject/Prompts/Hierarchy/Categories/Primary.category.json`] =
        JSON.stringify(
          {
            id: primaryCategoryId,
            displayName: 'Primary',
            shortDescription: null,
            description: 'Primary category description.'
          },
          null,
          2
        )
      structure[`${workspacePath}/DefaultProject/Prompts/Hierarchy/Categories/Empty.category.json`] =
        JSON.stringify(
          { id: emptyCategoryId, displayName: 'Empty', shortDescription: null, description: null },
          null,
          2
        )
      structure[getPromptCollectionCategoryOrderPath(`${workspacePath}/DefaultProject/Prompts/Hierarchy/Active`)] =
        JSON.stringify(
          {
            categories: [
              {
                categoryId: null,
                entries: [
                  { kind: 'prompt', id: 'categories-ui-root-before' },
                  { kind: 'prompt', id: 'categories-ui-root-after' }
                ]
              },
              {
                categoryId: primaryCategoryId,
                entries: [
                  { kind: 'prompt', id: 'categories-ui-category-prompt' },
                  { kind: 'prompt', id: 'categories-ui-second-category-prompt' }
                ]
              },
              { categoryId: emptyCategoryId, entries: [] }
            ]
          },
          null,
          2
        )

      return structure
    }

    case 'categories-single-level': {
      const rootName = 'CategoryRoot'
      /** Single supported category used to verify the flat category model. */
      const categoryId = createDeterministicId(`${workspacePath}:${rootName}/Category`)
      const structure = createWorkspaceWithCollections(workspacePath, [
        { folderName: rootName, displayName: 'Category Root' }
      ])
      structure[`${workspacePath}/DefaultProject/Prompts/${rootName}/Categories/Category.category.json`] =
        JSON.stringify(
          { id: categoryId, displayName: 'Category', shortDescription: null, description: null },
          null,
          2
        )
      structure[getPromptCollectionCategoryOrderPath(`${workspacePath}/DefaultProject/Prompts/${rootName}/Active`)] =
        JSON.stringify(
          {
            categories: [
              { categoryId: null, entries: [] },
              { categoryId, entries: [] }
            ]
          },
          null,
          2
        )

      return structure
    }

    case 'categories-controls': {
      /** Two categories used by the prompt movement fixture. */
      const primaryCategoryId = createDeterministicId(`${workspacePath}:Controls/Primary`)
      const secondaryCategoryId = createDeterministicId(`${workspacePath}:Controls/Secondary`)
      const structure = createWorkspaceWithCollections(workspacePath, [
        {
          folderName: 'Controls',
          displayName: 'Controls',
          prompts: [
            {
              id: 'categories-controls-first',
              title: 'First Category Prompt',
              promptText: 'First categorized prompt for movement controls.',
              category: primaryCategoryId
            },
            {
              id: 'categories-controls-second',
              title: 'Second Category Prompt',
              promptText: 'Second categorized prompt for movement controls.',
              category: primaryCategoryId
            }
          ]
        }
      ])
      structure[`${workspacePath}/DefaultProject/Prompts/Controls/Categories/Primary.category.json`] =
        JSON.stringify(
          { id: primaryCategoryId, displayName: 'Primary', shortDescription: null, description: null },
          null,
          2
        )
      structure[`${workspacePath}/DefaultProject/Prompts/Controls/Categories/Secondary.category.json`] =
        JSON.stringify(
          { id: secondaryCategoryId, displayName: 'Secondary', shortDescription: null, description: null },
          null,
          2
        )
      structure[getPromptCollectionCategoryOrderPath(`${workspacePath}/DefaultProject/Prompts/Controls/Active`)] =
        JSON.stringify(
          {
            categories: [
              { categoryId: null, entries: [] },
              {
                categoryId: primaryCategoryId,
                entries: [
                  { kind: 'prompt', id: 'categories-controls-first' },
                  { kind: 'prompt', id: 'categories-controls-second' }
                ]
              },
              { categoryId: secondaryCategoryId, entries: [] }
            ]
          },
          null,
          2
        )

      return structure
    }

    case 'virtual': {
      // Short: many small prompts for overscan
      const shortPrompts = Array.from({ length: 60 }, (_, i) => ({
        id: `short-${i + 1}`,
        title: `Short ${i + 1}`,
        promptText: 'one line'
      }))

      // Empty: many empty prompts for Monaco autoscroll tests
      const emptyPrompts = Array.from({ length: 80 }, (_, i) => ({
        id: `empty-${i + 1}`,
        title: `Empty ${i + 1}`,
        promptText: ''
      }))

      // Mixed: small + medium + large examples
      const mixedPrompts = [
        heightTestPrompts.singleLine,
        heightTestPrompts.threeLine,
        heightTestPrompts.tenLine,
        heightTestPrompts.twentyFiveLine,
        heightTestPrompts.fiftyLine
      ]

      // Long: many large prompts; keep IDs to match existing tests
      const longPrompts = Array.from({ length: 50 }, (_, i) => {
        const base = heightTestPrompts.twoHundredLine
        const uniquePrefix =
          i === VIRTUAL_FIND_FIRST_PROMPT_INDEX - 1 ? `${VIRTUAL_FIND_MARKER}\n` : ''
        const uniqueSuffix =
          i === VIRTUAL_FIND_LAST_PROMPT_INDEX - 1 ? `\n${VIRTUAL_FIND_MARKER}` : ''
        return {
          ...base,
          id: virtualFindPromptId(i + 1),
          title: `Large Prompt ${i + 1}`,
          promptText: `${uniquePrefix}${base.promptText}${uniqueSuffix}`
        }
      })

      // Long Mixed: 100 prompts with varying lengths to stress virtualization
      const longMixedTemplates = [
        heightTestPrompts.singleLine,
        heightTestPrompts.threeLine,
        heightTestPrompts.tenLine,
        heightTestPrompts.twentyFiveLine,
        heightTestPrompts.fiftyLine,
        heightTestPrompts.hundredLine,
        heightTestPrompts.twoHundredLine
      ]
      const longMixedPrompts = Array.from({ length: 100 }, (_, i) => {
        const base = longMixedTemplates[i % longMixedTemplates.length]
        return {
          id: `longmixed-${i + 1}`,
          title: `Long Mixed ${i + 1}`,
          promptText: base.promptText,
          createdAt: base.createdAt
        }
      })

      return createWorkspaceWithCollections(workspacePath, [
        { folderName: 'Short', displayName: 'Short', prompts: shortPrompts },
        { folderName: 'Empty', displayName: 'Empty', prompts: emptyPrompts },
        { folderName: 'Mixed', displayName: 'Mixed', prompts: mixedPrompts },
        { folderName: 'Long', displayName: 'Long', prompts: longPrompts },
        { folderName: 'LongMixed', displayName: 'Long Mixed', prompts: longMixedPrompts }
      ])
    }

    case 'virtual-placeholder': {
      const twentyLineBase = heightTestPrompts.twentyLine
      const placeholderPrompts = Array.from({ length: 100 }, (_, index) => ({
        id: `placeholder-${index + 1}`,
        title: `Placeholder Prompt ${index + 1}`,
        promptText: twentyLineBase.promptText,
        createdAt: twentyLineBase.createdAt
      }))

      return createWorkspaceWithCollections(workspacePath, [
        {
          folderName: 'PlaceholderHeight',
          displayName: 'Placeholder Height',
          prompts: placeholderPrompts
        }
      ])
    }

    case 'long-wrapped-lines': {
      const base = heightTestPrompts.longWrappedSingleLineOverflow
      const measurementPrompts = Array.from({ length: 80 }, (_, index) => ({
        id: `measurement-${index + 1}`,
        title: `Measurement Prompt ${index + 1}`,
        promptText: base.promptText,
        createdAt: base.createdAt
      }))

      return createWorkspaceWithCollections(workspacePath, [
        {
          folderName: 'LongWrappedSingles',
          displayName: 'Long Wrapped Singles',
          prompts: measurementPrompts
        }
      ])
    }

    default:
      throw new Error(`Unknown workspace scenario: ${scenario}`)
  }
}

/**
 * Adds a single collection to an existing workspace
 *
 * @param workspacePath - The path to the existing workspace
 * @param collectionConfig - Configuration for the collection to add
 * @returns The filesystem structure for the new collection
 */
function addCollectionToWorkspace(
  workspacePath: string,
  collectionConfig: PromptCollectionConfig
): Record<string, string | null> {
  const folderPath = `${workspacePath}/DefaultProject/Prompts/${collectionConfig.folderName}`
  const prompts = normalizePrompts(collectionConfig.prompts)
  const promptCollectionId =
    typeof collectionConfig.promptCollectionId === 'string'
      ? collectionConfig.promptCollectionId
      : createDeterministicId(`${workspacePath}:${collectionConfig.folderName}`)

  const structure: Record<string, string | null> = {
    [`${folderPath}/_CollectionInfo.json`]: JSON.stringify(
      createPromptCollectionInfo(collectionConfig.displayName, promptCollectionId),
      null,
      2
    )
  }
  for (const status of getContentStatusFolders('prompt')) {
    const records = prompts.filter((prompt) => getPromptStatusFolderDefinition(prompt.status ?? PromptStatus.Todo).id === status.id)
    const prefix = `${folderPath}/${status.directoryName}`
    Object.assign(structure, createPromptRecords(prefix, records))
    if (status.ordering === 'category' && (status.id === 'active' || records.length)) {
      structure[getPromptCollectionCategoryOrderPath(prefix)] = JSON.stringify(categoryOrderFile('prompt', records))
    }
  }
  addPromptCollectionSettingsFiles(structure, folderPath, collectionConfig)

  return structure
}

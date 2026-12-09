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
  type PromptInstructionSetReference
} from '@shared/domain/prompt/Prompt'
import { PromptInstructionSetStatus, type PromptInstructionSetPersisted } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import {
  VIRTUAL_FIND_FIRST_PROMPT_INDEX,
  VIRTUAL_FIND_LAST_PROMPT_INDEX,
  VIRTUAL_FIND_MARKER,
  virtualFindPromptId
} from '../helpers/VirtualFindTestConstants'

const createPromptCollectionInfo = (
  displayName: string,
  collectionId: string,
  kind: 'prompt' | 'instructionSet' = 'prompt'
) => {
  return { displayName, collectionId, kind }
}

/** Returns the CategoryOrder path for one prompt or instruction set status folder. */
const getPromptCollectionCategoryOrderPath = (folderPath: string): string =>
  `${folderPath}/_CategoryOrder.json`


/** Builds root category groups while preserving configured fixture order. */
const categoryOrderFile = (
  kind: 'prompt' | 'instructionSet',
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
    instructionSets?: PromptInstructionSetReference[] | null
    category?: string
  }>
}

/** Instruction set content owned by a fixture collection or category. */
export interface PromptInstructionSetFixture {
  id: string
  title?: string
  fallbackTitle?: string
  instructionSetText: string
  createdAt?: string
  category?: string
}

/** Category fixture owned directly by an instruction set collection. */
export interface PromptInstructionSetCategoryConfig {
  categoryName: string
  displayName: string
  categoryId?: string
  /** Body assigned to new instruction sets in this fixture category. */
  initialPromptText?: string
  instructionSets?: PromptInstructionSetFixture[]
}

/** Instruction set collection fixture. */
export interface PromptInstructionSetCollectionConfig {
  folderName: string
  displayName: string
  collectionId?: string
  description?: string
  categories?: PromptInstructionSetCategoryConfig[]
  instructionSets?: PromptInstructionSetFixture[]
}

/** Task-prompt input accepted by library fixture builders. */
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
 * Options for library creation
 */
interface LibraryOptions {
  settings?: { libraryId?: string; libraryName?: string }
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
      ...(prompt.instructionSets !== undefined ? { instructionSets: prompt.instructionSets } : {}),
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
const libraryScenarios = {
  populated: {
    description: 'Library with sample prompts for integration testing',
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
 * Predefined library scenarios for common test cases
 */
export type LibraryScenario =
  | 'empty' // Truly empty (just directory)
  | 'minimal' // Basic library structure with settings
  | 'sample' // Library with Examples and Development prompt collections
  | 'height' // Library with collections for height tests
  | 'categories' // Library with a prompt collection containing one category
  | 'categories-ui' // Dedicated category screen rendering fixture
  | 'categories-controls' // Dedicated category two-prompt movement-control fixture
  | 'categories-single-level' // Dedicated single-level category fixture
  | 'virtual' // Library with collections for virtualization/overscan tests
  | 'long-wrapped-lines' // Library with wrapped prompts that overflow default estimations
  | 'virtual-placeholder' // Library with prompts tailored for placeholder hydration tests

export const DEFAULT_LIBRARIES: Record<
  Exclude<LibraryScenario, 'empty' | 'minimal'> | 'empty' | 'minimal',
  string
> = {
  empty: '/libraries/empty',
  minimal: '/libraries/minimal',
  sample: '/libraries/sample',
  height: '/libraries/height',
  categories: '/libraries/categories',
  'categories-ui': '/libraries/categories-ui',
  'categories-controls': '/libraries/categories-controls',
  'categories-single-level': '/libraries/categories-single-level',
  virtual: '/libraries/virtual',
  'long-wrapped-lines': '/libraries/long-wrapped-lines',
  'virtual-placeholder': '/libraries/virtual-placeholder'
}

export function getLibraryPath(scenario: LibraryScenario): string {
  return DEFAULT_LIBRARIES[scenario]
}

/**
 * Creates a basic library with minimal required structure
 *
 * @param libraryPath - The path where the library should be created
 * @param options - Optional configuration for the library
 * @returns The filesystem structure object
 */
function createBasicLibrary(
  libraryPath: string,
  options: LibraryOptions = {}
): Record<string, string | null> {
  const { settings = {} } = options
  const libraryId =
    typeof settings.libraryId === 'string'
      ? settings.libraryId
      : createDeterministicId(libraryPath)
  const libraryName =
    typeof settings.libraryName === 'string'
      ? settings.libraryName
      : libraryPath.split('/').at(-1) ?? 'Library'

  const structure: Record<string, string | null> = {
    [`${libraryPath}/DefaultProject/ProjectInfo.json`]: JSON.stringify({
      id: createDeterministicId(`${libraryPath}:DefaultProject`), name: 'Default Project'
    }),
    [`${libraryPath}/DefaultProject/Prompts`]: null,
    [`${libraryPath}/DefaultProject/Instruction Sets`]: null,
    [`${libraryPath}/library.json`]: JSON.stringify(
      { id: libraryId, name: libraryName },
      null,
      2
    )
  }

  return structure
}

/**
 * Creates a library with specified prompt collections
 *
 * @param libraryPath - The path where the library should be created
 * @param collectionConfigs - Array of collection configurations to create
 * @param libraryOptions - Optional library configuration
 * @returns The filesystem structure object
 */
export function createLibraryWithCollections(
  libraryPath: string,
  collectionConfigs: PromptCollectionConfig[],
  libraryOptions: LibraryOptions = {}
): Record<string, string | null> {
  // First create basic library
  const structure = createBasicLibrary(libraryPath, libraryOptions)

  // Add each collection
  for (const collection of collectionConfigs) {
    Object.assign(structure, addCollectionToLibrary(libraryPath, collection))
  }

  return structure
}

export function createLibraryWithInstructionSetCollections(
  libraryPath: string,
  collectionConfigs: PromptInstructionSetCollectionConfig[]
): Record<string, string | null> {
  const structure = createBasicLibrary(libraryPath)
  /** Creates one flat instruction set root with its category fixtures. */
  const addCollection = (collection: PromptInstructionSetCollectionConfig): string => {
    const folderPath = `${libraryPath}/DefaultProject/Instruction Sets/${collection.folderName}`
    const collectionId =
      collection.collectionId ?? createDeterministicId(`${libraryPath}:instructionSet:${folderPath}`)
    /** Root-owned instruction sets that remain Uncategorized. */
    const rootInstructionSets = collection.instructionSets ?? []
    /** Category fixtures owned by this instruction set root. */
    const categoryFixtures = (collection.categories ?? []).map((category) => ({
      categoryId:
        category.categoryId ??
        createDeterministicId(`${libraryPath}:instructionSet:${folderPath}/${category.categoryName}`),
      displayName: category.displayName,
      initialPromptText: category.initialPromptText ?? '',
      instructionSets: category.instructionSets ?? []
    }))

    structure[`${folderPath}/_CollectionInfo.json`] = JSON.stringify(
      createPromptCollectionInfo(collection.displayName, collectionId, 'instructionSet'),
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
          initialPromptText: categoryFixture.initialPromptText
        },
        null,
        2
      )
    }
    /** Each instruction set record carries its category ID. */
    const instructionSets = [
      ...rootInstructionSets,
      ...categoryFixtures.flatMap((categoryFixture) =>
        categoryFixture.instructionSets.map((instructionSet) => ({
          ...instructionSet,
          category: categoryFixture.categoryId
        }))
      )
    ]
    structure[getPromptCollectionCategoryOrderPath(`${folderPath}/Active`)] = JSON.stringify(
      {
        categories: [
          {
            categoryId: null,
            entries: rootInstructionSets.map((instructionSet) => ({ kind: 'instructionSet', id: instructionSet.id }))
          },
          ...categoryFixtures.map((categoryFixture) => ({
            categoryId: categoryFixture.categoryId,
            entries: categoryFixture.instructionSets.map((instructionSet) => ({
              kind: 'instructionSet',
              id: instructionSet.id
            }))
          }))
        ]
      },
      null,
      2
    )

    for (const instructionSet of instructionSets) {
      const title = instructionSet.title ?? ''
      const fallbackTitle = instructionSet.fallbackTitle ?? ''
      const instructionSetData: PromptInstructionSetPersisted = {
        id: instructionSet.id,
        title,
        fallbackTitle,
        createdAt: instructionSet.createdAt ?? DEFAULT_PROMPT_TIMESTAMP,
        modifiedAt: new Date().toISOString(),
        instructionSetText: instructionSet.instructionSetText,
        status: PromptInstructionSetStatus.Active,
        ...(instructionSet.category !== undefined ? { category: instructionSet.category } : {})
      }
      structure[`${folderPath}/Active/${instructionSet.id}.instructionSet.json`] =
        JSON.stringify(instructionSetData)
    }

    return collectionId
  }

  collectionConfigs.forEach(addCollection)

  return structure
}

/**
 * Creates a library using a predefined scenario
 *
 * @param libraryPath - The path where the library should be created
 * @param scenario - The predefined scenario to use
 * @returns The filesystem structure object
 */
export function setupLibraryScenario(
  libraryPath: string,
  scenario: LibraryScenario
): Record<string, string | null> {
  switch (scenario) {
    case 'empty':
      return { [`${libraryPath}`]: null }

    case 'minimal':
      return createBasicLibrary(libraryPath)

    case 'sample':
      return createLibraryWithCollections(libraryPath, [
        { ...libraryScenarios.populated.examplesCollection },
        { ...libraryScenarios.populated.developmentCollection }
      ])

    case 'height': {
      const heightPromptCollections = createSinglePromptCollectionsFromPromptCollection(heightTestPrompts)
      return createLibraryWithCollections(libraryPath, heightPromptCollections)
    }

    case 'categories': {
      /** Category fixture owned directly by the Main collection. */
      const categoryId = createDeterministicId(`${libraryPath}:Main/Category`)
      const structure = createLibraryWithCollections(libraryPath, [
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
      structure[`${libraryPath}/DefaultProject/Prompts/Main/Categories/Category.category.json`] = JSON.stringify(
        { id: categoryId, displayName: 'Category', shortDescription: null, initialPromptText: '' },
        null,
        2
      )

      return structure
    }

    case 'categories-ui': {
      /** Category IDs provide deterministic identities for category UI tests. */
      const primaryCategoryId = createDeterministicId(`${libraryPath}:Hierarchy/Primary`)
      const emptyCategoryId = createDeterministicId(`${libraryPath}:Hierarchy/Empty`)
      const structure = createLibraryWithCollections(libraryPath, [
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
      structure[`${libraryPath}/DefaultProject/Prompts/Hierarchy/Categories/Primary.category.json`] =
        JSON.stringify(
          {
            id: primaryCategoryId,
            displayName: 'Primary',
            shortDescription: null,
            initialPromptText: ''
          },
          null,
          2
        )
      structure[`${libraryPath}/DefaultProject/Prompts/Hierarchy/Categories/Empty.category.json`] =
        JSON.stringify(
          { id: emptyCategoryId, displayName: 'Empty', shortDescription: null, initialPromptText: '' },
          null,
          2
        )
      structure[getPromptCollectionCategoryOrderPath(`${libraryPath}/DefaultProject/Prompts/Hierarchy/Active`)] =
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
      const categoryId = createDeterministicId(`${libraryPath}:${rootName}/Category`)
      const structure = createLibraryWithCollections(libraryPath, [
        { folderName: rootName, displayName: 'Category Root' }
      ])
      structure[`${libraryPath}/DefaultProject/Prompts/${rootName}/Categories/Category.category.json`] =
        JSON.stringify(
          { id: categoryId, displayName: 'Category', shortDescription: null, initialPromptText: '' },
          null,
          2
        )
      structure[getPromptCollectionCategoryOrderPath(`${libraryPath}/DefaultProject/Prompts/${rootName}/Active`)] =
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
      const primaryCategoryId = createDeterministicId(`${libraryPath}:Controls/Primary`)
      const secondaryCategoryId = createDeterministicId(`${libraryPath}:Controls/Secondary`)
      const structure = createLibraryWithCollections(libraryPath, [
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
      structure[`${libraryPath}/DefaultProject/Prompts/Controls/Categories/Primary.category.json`] =
        JSON.stringify(
          { id: primaryCategoryId, displayName: 'Primary', shortDescription: null, initialPromptText: '' },
          null,
          2
        )
      structure[`${libraryPath}/DefaultProject/Prompts/Controls/Categories/Secondary.category.json`] =
        JSON.stringify(
          { id: secondaryCategoryId, displayName: 'Secondary', shortDescription: null, initialPromptText: '' },
          null,
          2
        )
      structure[getPromptCollectionCategoryOrderPath(`${libraryPath}/DefaultProject/Prompts/Controls/Active`)] =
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
      const longMixedBodies = [
        heightTestPrompts.singleLine,
        heightTestPrompts.threeLine,
        heightTestPrompts.tenLine,
        heightTestPrompts.twentyFiveLine,
        heightTestPrompts.fiftyLine,
        heightTestPrompts.hundredLine,
        heightTestPrompts.twoHundredLine
      ]
      const longMixedPrompts = Array.from({ length: 100 }, (_, i) => {
        const base = longMixedBodies[i % longMixedBodies.length]
        return {
          id: `longmixed-${i + 1}`,
          title: `Long Mixed ${i + 1}`,
          promptText: base.promptText,
          createdAt: base.createdAt
        }
      })

      return createLibraryWithCollections(libraryPath, [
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

      return createLibraryWithCollections(libraryPath, [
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

      return createLibraryWithCollections(libraryPath, [
        {
          folderName: 'LongWrappedSingles',
          displayName: 'Long Wrapped Singles',
          prompts: measurementPrompts
        }
      ])
    }

    default:
      throw new Error(`Unknown library scenario: ${scenario}`)
  }
}

/**
 * Adds a single collection to an existing library
 *
 * @param libraryPath - The path to the existing library
 * @param collectionConfig - Configuration for the collection to add
 * @returns The filesystem structure for the new collection
 */
function addCollectionToLibrary(
  libraryPath: string,
  collectionConfig: PromptCollectionConfig
): Record<string, string | null> {
  const folderPath = `${libraryPath}/DefaultProject/Prompts/${collectionConfig.folderName}`
  const prompts = normalizePrompts(collectionConfig.prompts)
  const promptCollectionId =
    typeof collectionConfig.promptCollectionId === 'string'
      ? collectionConfig.promptCollectionId
      : createDeterministicId(`${libraryPath}:${collectionConfig.folderName}`)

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

import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'
import svelte from 'eslint-plugin-svelte'

/** Disk access belongs to storage adapters and the named lifecycle exceptions. */
const directStorageImports = {
  group: ['better-sqlite3', 'fs', 'node:fs', 'fs/promises', 'node:fs/promises', '**/fs-provider', '**/AtomicDataTransaction'],
  message: 'Use the domain mutation framework for persisted edits.'
}

/** Reads and queue flushes remain available to renderer features. */
const rendererMutationImports = [
  directStorageImports,
  { regex: '/(RevisionCollections|RevisionMutation|RevisionMutationTransactionRegistry)(\\.ts)?$',
    importNames: ['runRevisionMutation', 'mutatePacedRevisionUpdateTransaction', 'mutatePacedUpdateTransaction',
      'createRevisionMutationRunner', 'createPacedRevisionUpdateMutationRunner'],
    message: 'Dispatch edits through RendererDomainMutation.' },
  { group: ['@tanstack/svelte-db', '@tanstack/db'], importNames: ['createTransaction', 'createOptimisticAction', 'createPacedMutations'],
    message: 'Dispatch edits through RendererDomainMutation.' }
]

/** Feature code may query an entity's adapter. Only the framework can write through it. */
const directStorageCommand = {
  selector: "MemberExpression[object.property.name='persistence'][property.name='command']",
  message: 'Only the atomic domain transaction calls storage commands.'
}

/** Each lifecycle entry point may import only the storage operations it uses. */
const mainStorageImports = (allowImportNames) => ['error', { patterns: [
  { regex: '(^|/)Persistence/', ...(allowImportNames && { allowImportNames }),
    message: 'Use a domain mutation to persist feature data.' },
  directStorageImports
] }]

export default [
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'build/**',
      'out/**',
      'out-test/**',
      'temp/**',
      'reporters/**',
      '.vscode/**',
      '.agents/**',
      // Skip the agent sandbox's AWS directory mount, which is absent in Windows.
      '.aws/**',
      '.git/**',
      '.gitignore',
      '.eslintignore',
      '.eslintrc',
      '.prettierrc',
      '*.config.ts',
      'tests/legacy/**'
    ]
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  ...svelte.configs['flat/recommended'],
  {
    files: ['**/*.svelte'],
    languageOptions: {
      parser: svelte.parser,
      parserOptions: {
        lib: ['es2024', 'dom'],
        parser: tseslint.parser
      },
      globals: {
        window: 'readonly',
        document: 'readonly',
        console: 'readonly'
      }
    },
    processor: svelte.processors.svelte
  },
  {
    files: ['**/*.js', '**/*.ts', '**/*.svelte.ts'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parser: tseslint.parser,
      globals: {
        // Browser globals that should be readonly
        window: 'readonly',
        document: 'readonly',
        location: 'readonly',
        history: 'readonly',
        navigator: 'readonly',

        // Browser globals that can be modified
        console: 'writable',
        localStorage: 'writable',
        sessionStorage: 'writable',

        // Timer functions that can be modified
        setTimeout: 'writable',
        clearTimeout: 'writable',
        setInterval: 'writable',
        clearInterval: 'writable',

        // Node.js globals
        process: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly'
      }
    },
    rules: {
      // TypeScript specific rules
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_'
        }
      ],

      // General rules
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-explicit-any': 'off',

      // Global modification rules
      'no-global-assign': [
        'error',
        {
          exceptions: ['console', 'localStorage', 'sessionStorage']
        }
      ]
    }
  },
  // Add specific configuration for preload files
  {
    files: ['src/preload/**/*.ts', 'src/preload/**/*.tsx'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        window: 'readonly'
      }
    }
  },
  // Persisted feature edits enter through shared planners. The listed main files own storage or lifecycle work.
  {
    files: ['src/main/**/*.ts', 'src/shared/**/*.ts'],
    ignores: [
      'src/main/{Data,Persistence,IntegrationTests}/**', 'src/main/Mutations/DomainMutation.ts',
      'src/main/{index,fs-provider,PersistentLogWriter}.ts'
    ],
    rules: {
      'no-restricted-imports': mainStorageImports(),
      'no-restricted-syntax': ['error', directStorageCommand]
    }
  },
  ...Object.entries({
    'NormalStartup.ts': ['initializeDatabase'],
    'libraryDialog.ts': ['listLibraryPickerEntries', 'listLibraries'],
    'Library/createLibrary.ts': ['emptyContents', 'listLibraryPaths', 'parseMarkdownFrontmatter', 'publishInitializedLibrary'],
    'Library/LibraryLoader.ts': ['attachLibrary', 'detachLibrary', 'contentKinds', 'readLibraryContent',
      'needsLibraryOrderRepair', 'listSavedAttachedNoteIds'],
    'Library/LibraryTabSession.ts': ['hasLegacyTabSession', 'readLegacyTabSession'],
    'Library/renameLibrary.ts': ['attachLibrary', 'detachLibrary', 'isAttachedLibrary', 'listLibraries', 'librariesDirectory'],
    'Mutations/LibraryMutations.ts': ['detachLibrary']
  }).map(([file, imports]) => ({
    files: [`src/main/${file}`],
    rules: { 'no-restricted-imports': mainStorageImports(imports) }
  })),
  // Hand-written mutation handlers are reserved for the three managed-file lifecycle operations.
  {
    files: ['src/main/Mutations/**/*.ts'],
    ignores: ['src/main/Mutations/DomainMutation.ts'],
    rules: {
      'no-restricted-syntax': ['error', directStorageCommand,
        { selector: "CallExpression[callee.object.name='ipcMain'][callee.property.name='handle']:not([arguments.0.value=/^(create-library|rename-library|close-library)$/])",
          message: 'Register feature commands with handleMainDomainMutation.' }
      ]
    }
  },
  // Renderer queries, native dialogs and managed-file operations are the only direct feature IPC calls.
  {
    files: ['src/renderer/src/**/*.{ts,svelte}'],
    ignores: ['src/renderer/src/data/IpcFramework/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [...rendererMutationImports,
        { regex: '/Ipc(Request)?Invoke(\\.ts)?$', importNames: ['ipcInvoke', 'ipcInvokeWithPayload'],
          message: 'Use a feature query or domain mutation instead of calling IPC directly.' }
      ] }],
      'no-restricted-globals': ['error', { globals: ['localStorage', 'indexedDB'], checkGlobalObject: true }],
      'no-restricted-syntax': ['error',
        { selector: "MemberExpression[property.name='ipcRenderer']", message: 'Use a domain mutation or the renderer IPC query helpers.' },
        { selector: "CallExpression[callee.name=/^ipcInvoke(WithPayload)?$/]:not([arguments.0.value=/^(create-library|rename-library|close-library|load-library-by-path|load-prompt-collection-initial|list-libraries|list-library-picker-entries|open-library-folder|select-library-folder)$/])",
          message: 'Dispatch persisted edits through RendererDomainMutation.' }
      ]
    }
  },
  // These call sites use only the explicit read, dialog and lifecycle channels allowed above.
  {
    files: [
      'src/renderer/src/data/Queries/{LibraryQuery,PromptCollectionQuery}.ts',
      'src/renderer/src/data/Mutations/LibraryMutations.ts',
      'src/renderer/src/{features/home/HomeScreen,features/library/LibrarySummary,common/cthulhu-ui/FolderInput}.svelte'
    ],
    rules: { 'no-restricted-imports': ['error', { patterns: rendererMutationImports }] }
  },
  // Add specific configuration for test files
  {
    files: ['tests/**/*.ts', 'tests/**/*.tsx'],
    languageOptions: {
      parser: tseslint.parser,
      globals: {
        // Node.js globals
        process: 'readonly',
        console: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        // Vitest globals
        describe: 'readonly',
        it: 'readonly',
        test: 'readonly',
        expect: 'readonly',
        beforeEach: 'readonly',
        beforeAll: 'readonly',
        afterEach: 'readonly',
        afterAll: 'readonly',
        vi: 'readonly',
        // Playwright globals
        page: 'readonly',
        context: 'readonly',
        browser: 'readonly'
      }
    },
    rules: {
      // Allow any in test files for mocking
      '@typescript-eslint/no-explicit-any': 'off',
      // Allow console in tests
      'no-console': 'off'
    }
  },
  // Add specific configuration for Playwright test utilities
  {
    files: ['tests/playwright/**/*.ts', 'tests/helpers/**/*.ts'],
    rules: {
      // Allow empty destructuring patterns in Playwright fixtures
      'no-empty-pattern': 'off'
    }
  }
]

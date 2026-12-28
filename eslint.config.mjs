import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'
import svelte from 'eslint-plugin-svelte'

/** Disk access belongs to storage adapters and the named lifecycle exceptions. */
const directStorageImports = {
  group: ['better-sqlite3', 'fs', 'node:fs', 'fs/promises', 'node:fs/promises', '**/fs-provider', '**/AtomicDataTransaction'],
  message: 'Use the domain mutation framework for persisted edits.'
}

/** Reads and queue flushes remain available to renderer features. */
const rendererImports = (...restrictions) => ['error', { patterns: [
  directStorageImports,
  { regex: '/(RevisionCollections|RevisionMutation|RevisionMutationTransactionRegistry)(\\.ts)?$',
    importNames: ['runRevisionMutation', 'mutatePacedRevisionUpdateTransaction', 'mutatePacedUpdateTransaction',
      'createRevisionMutationRunner', 'createPacedRevisionUpdateMutationRunner'],
    message: 'Dispatch edits through RendererDomainMutation.' },
  { group: ['@tanstack/svelte-db', '@tanstack/db'], importNames: ['createTransaction', 'createOptimisticAction', 'createPacedMutations'],
    message: 'Dispatch edits through RendererDomainMutation.' },
  ...restrictions
] }]

const domainDispatch = {
  regex: '/(RendererDomainMutation|MarkdownContentMutations)(\\.ts)?$',
  message: 'Import a named operation from data/Mutations. Define domain mutations there.'
}

const rawIpc = {
  regex: '/(Ipc(Request)?Invoke|AuthoritativeQuery)(\\.ts)?$',
  importNames: ['ipcInvoke', 'ipcInvokeWithPayload', 'runRendererAuthoritativeQuery'],
  message: 'Use a named query, library operation, or domain mutation.'
}

/** Feature code may query an entity's adapter. Only the framework can write through it. */
const directStorageCommand = {
  selector: "MemberExpression[object.property.name='persistence'][property.name='command']",
  message: 'Only the atomic domain transaction calls storage commands.'
}

/** Each lifecycle entry point may import only the storage operations it uses. */
const mainStorageImports = (allowImportNames, ...restrictions) => ['error', { patterns: [
  { regex: '(^|/)Persistence/', ...(allowImportNames && { allowImportNames }),
    message: 'Use a domain mutation to persist feature data.' },
  directStorageImports,
  ...restrictions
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
    'updates/Providers.ts': ['cleanProviderFiles', 'installProvider', 'readInstalledCli', 'uninstallProvider'],
    'libraryDialog.ts': ['listLibraryPickerEntries', 'listLibraries'],
    'Library/createLibrary.ts': ['emptyContents', 'listLibraryPaths', 'parseMarkdownFrontmatter', 'publishInitializedLibrary'],
    'Library/LibraryLoader.ts': ['attachLibrary', 'detachLibrary', 'contentKinds', 'readLibraryContent',
      'isAttachedLibrary', 'needsLibraryOrderRepair', 'listSavedAttachedNoteIds'],
    'Library/LibraryTabSession.ts': ['readWindowTabs', 'readLibraryTab'],
    'Library/renameLibrary.ts': ['attachLibrary', 'detachLibrary', 'isAttachedLibrary', 'listLibraries', 'librariesDirectory'],
    'Mutations/LibraryMutations.ts': ['detachLibrary']
  }).map(([file, imports]) => ({
    files: [`src/main/${file}`],
    rules: { 'no-restricted-imports': mainStorageImports(imports) }
  })),
  // The framework and managed-library lifecycle own raw mutation handlers.
  {
    files: ['src/main/Mutations/**/*.ts'],
    ignores: ['src/main/Mutations/{DomainMutation,LibraryMutations}.ts'],
    rules: {
      'no-restricted-imports': mainStorageImports(undefined, {
        group: ['electron', 'electron/main'], importNames: ['ipcMain', 'default'],
        message: 'Register feature commands with handleMainDomainMutation.'
      })
    }
  },
  // UI code uses named operations. Reads and autosave flushes stay available throughout the renderer.
  {
    files: ['src/renderer/src/**/*.{ts,svelte}'],
    ignores: ['src/renderer/src/data/IpcFramework/**'],
    rules: {
      'no-restricted-imports': rendererImports(domainDispatch, rawIpc),
      'no-restricted-globals': ['error', { globals: ['localStorage', 'indexedDB'], checkGlobalObject: true }],
      'no-restricted-syntax': ['error',
        { selector: "MemberExpression[property.name='ipcRenderer']", message: 'Use a domain mutation or the renderer IPC query helpers.' }
      ]
    }
  },
  // Queries and library lifecycle operations call IPC. Only mutation modules dispatch domain edits.
  ...[
    ['Queries/**/*.ts', rendererImports(domainDispatch)],
    ['Mutations/**/*.ts', rendererImports(rawIpc)],
    ['Mutations/LibraryMutations.ts', rendererImports()]
  ].map(([path, rule]) => ({
    files: [`src/renderer/src/data/${path}`],
    rules: { 'no-restricted-imports': rule }
  })),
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

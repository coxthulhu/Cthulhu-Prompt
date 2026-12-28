import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { UserConfig } from 'electron-vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { appendImportMetaUrlOptimizeDepsPlugin } from './build/vite/appendImportMetaUrlOptimizeDepsPlugin'
import { devWindowOrder } from './build/vite/devWindowOrder'
import { findAvailablePort } from './build/vite/findAvailablePort'

// Allow silencing build logs during Playwright runs.
// Reads `VITE_LOG_LEVEL` env var and applies to all bundles.
// Default is 'info'; use 'error' or 'silent' to reduce output.
const logLevel = (process.env.VITE_LOG_LEVEL as 'info' | 'warn' | 'error' | 'silent') || 'info'

export default defineConfig(async (): Promise<UserConfig> => ({
  main: {
    // Reduce noisy build logs when desired (e.g., in CI/E2E runs).
    // Purpose: make Playwright output concise and avoid tool truncation.
    logLevel,
    plugins: [externalizeDepsPlugin(), devWindowOrder()],
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  preload: {
    // The sandboxed preview only receives a tab appearance, without the application bridge.
    build: {
      rollupOptions: {
        input: { index: resolve('src/preload/index.ts'), tabPreview: resolve('src/preload/tabPreview.ts') }
      }
    },
    // Purpose: keep preload build logs consistent with chosen log level.
    logLevel,
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  renderer: {
    // Keep the floating tab independent of application startup, Monaco and library hydration.
    build: {
      rollupOptions: {
        input: [resolve('src/renderer/index.html'), resolve('src/renderer/tab-preview.html')]
      }
    },
    // Purpose: renderer build is the noisiest; suppress when needed.
    logLevel,
    // Monaco VSCode TextMate worker uses code-splitting; Vite worker output must be ES modules.
    worker: {
      format: 'es'
    },
    optimizeDeps: {
      // Preserve the diff worker's relative URL for Vite's native worker handling in dev.
      exclude: ['@vscode/diff']
    },
    server: {
      host: '127.0.0.1',
      port: await findAvailablePort('127.0.0.1'),
      strictPort: true
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [
      appendImportMetaUrlOptimizeDepsPlugin,
      tailwindcss(),
      svelte({
        // Disable Svelte HMR so Vite triggers a full window reload on file changes.
        compilerOptions: { hmr: false }
      })
    ]
  }
}))

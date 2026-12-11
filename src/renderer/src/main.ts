import './app.css'
import { receiveCommittedSnapshots } from './data/IpcFramework/AuthoritativeSnapshots'
import { mount } from 'svelte'
import { loadSystemSettings } from './data/Queries/SystemSettingsQuery'
import { loadUserPersistence } from './data/Queries/UserPersistenceQuery'
import { initializeSvelteVirtualWindowHydrationControls } from './common/virtual-window/SvelteVirtualWindowHydrationControls'
import { initMonacoVscode } from './lib/monacoVscode'
import { initializeRendererErrorLogging } from './app/rendererErrorLogging'
import { initializePlaywrightTestControls } from './app/playwrightTestControls'

initializeRendererErrorLogging()
initializeSvelteVirtualWindowHydrationControls()
initializePlaywrightTestControls()

const bootstrap = async (): Promise<void> => {
  // Subscribe before startup queries so a commit during hydration cannot be missed.
  window.windowControls.onCommittedSnapshots(receiveCommittedSnapshots)
  // Side effect: block first render until authoritative system settings are loaded.
  await loadSystemSettings()
  // Side effect: block first render until authoritative user persistence is loaded.
  await loadUserPersistence()

  // Side effect: initialize Monaco VS Code services once before the first editor is created.
  await initMonacoVscode()
  // Side effect: warm Monaco after VS Code services are available so real editors mount faster.
  const { warmupMonacoEditor } = await import('./common/Monaco')
  await warmupMonacoEditor()
  const { default: App } = await import('./App.svelte')

  mount(App, {
    target: document.getElementById('root')!
  })
}

void bootstrap().catch((error) => {
  console.error('Failed to load startup renderer state.', error)
})

export default bootstrap

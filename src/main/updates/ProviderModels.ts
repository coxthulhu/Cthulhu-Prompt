import { createInterface } from 'node:readline'
import type { ProviderId, ProviderModel } from '@shared/runtime/Providers'
import { launchCodex, launchProvider, runProvider } from './ProviderLauncher'

/** Legacy families from T3 Code's model-manifest.json. New CLI models are visible by default. */
const excluded = new Set([
  '', 'auto', 'default',
  'gpt-6.2-astra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-5.6-sol', 'gpt-5.6-terra',
  'gpt-5.6-luna', 'gpt-5.5', 'gpt-5.4-mini', 'gpt-5.3-codex-spark',
  'claude-fable-5-1', 'claude-fable-5', 'claude-opus-5', 'claude-opus-4-8', 'claude-opus-4-7',
  'claude-opus-4-6', 'claude-opus-4-5', 'claude-sonnet-5', 'claude-sonnet-4-6', 'claude-haiku-4-5',
  'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-pro-agent', 'gemini-3.1-pro'
])

/** Follow Codex's cursor through the entire visible catalog. */
async function codexModels(path: string): Promise<ProviderModel[]> {
  /** Each page uses the same initialized server. */
  const child = launchCodex(path, 30000)
  /** Keep the order Codex supplies across page boundaries. */
  const models: ProviderModel[] = []
  /** Only accept the response to the outstanding request. */
  let request = 1
  try {
    for await (const line of child.messages) {
      /** Ignore notifications unrelated to the model list. */
      const { id, result, error } = JSON.parse(line)
      if (id !== request) continue
      if (error) break
      if (id === 1) child.send('initialized')
      else {
        for (const entry of result.data) {
          if (!entry.hidden) models.push({ id: entry.model, name: entry.displayName })
        }
        if (!result.nextCursor) return models
      }
      child.send('model/list', ++request, { cursor: result.nextCursor })
    }
    throw new Error('Codex did not complete model discovery')
  } finally {
    child.stop()
    await child.exit
  }
}

/** Read Claude Code's SDK initialization response without sending a prompt or running session hooks. */
async function claudeModels(path: string): Promise<ProviderModel[]> {
  /** This temporary process needs neither a saved transcript nor project tools. */
  const child = launchProvider('claude', path, [
    '--print', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--no-session-persistence', '--strict-mcp-config', '--settings', '{"disableAllHooks":true}'
  ], { timeout: 30000 })
  child.stderr.resume()
  try {
    /** Listen before writing the only control request. */
    const messages = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    child.write(JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } }))
    for await (const line of messages) {
      /** The CLI may also emit unrelated startup events. */
      const { type, response } = JSON.parse(line)
      if (type !== 'control_response' || response.request_id !== 'models') continue
      if (response.subtype !== 'success') break
      /** Prefer the underlying model when Claude reports both an alias and a versioned ID. */
      const models: ProviderModel[] = []
      for (const entry of response.response.models) {
        if (!excluded.has(entry.value.trim().toLowerCase())) {
          models.push({ id: entry.resolvedModel || entry.value, name: entry.displayName })
        }
      }
      return models
    }
    throw new Error('Claude did not complete model discovery')
  } finally {
    child.stop()
    await child.exit
  }
}

/** Request structured model metadata with agy's global output flag before the subcommand. */
async function antigravityModels(path: string): Promise<ProviderModel[]> {
  const { stdout, code } = await runProvider('antigravity', path, ['--output-format', 'json', 'models'], { timeout: 30000 })
  if (code !== 0) throw new Error('Antigravity model discovery failed')
  /** Only an explicit empty array represents a successful check with zero models. */
  const { status, command } = JSON.parse(stdout)
  const models = command?.data?.models
  if (status !== 'SUCCESS' || command?.name !== 'models' || !Array.isArray(models)) {
    throw new Error('Unrecognized Antigravity model list')
  }
  return models.map((entry) => {
    if (typeof entry?.id !== 'string' || typeof entry.label !== 'string') {
      throw new Error('Invalid Antigravity model')
    }
    return { id: entry.id, name: entry.label }
  })
}

/** Display each underlying model once, keeping the first reported ID for its tooltip. */
export async function readProviderModels(id: ProviderId, path: string): Promise<ProviderModel[]> {
  /** Each provider uses the same managed executable and launch profile as its account check. */
  const reported = await { codex: codexModels, claude: claudeModels, antigravity: antigravityModels }[id](path)
  /** A Map preserves provider order even when aliases occur on another page. */
  const models = new Map<string, ProviderModel>()
  for (const model of reported) {
    /** Match context, dated Claude releases and Antigravity effort variants by family. */
    let family = model.id.trim().toLowerCase().replace(/\[\d+[km]\]$/, '')
    if (family.startsWith('claude-')) family = family.replace(/-\d{8}$/, '').replace(/(\d)\.(\d)$/, '$1-$2')
    if (id === 'antigravity') family = family.replace(/-(?:low|medium|high|xhigh|max)$/, '')
    if (excluded.has(family) || models.has(family)) continue
    /** Remove only variant labels, retaining names like Orchestrator (Carbon). */
    let name = model.name.trim().replace(/\s*(?:\((?:low|medium|high|xhigh|max|\d+[km] context)\)|\[\d+[km]\])$/i, '')
    /** Claude often labels an entire versioned family with just its alias, such as Opus. */
    const claude = /^claude-([a-z]+)-(\d+(?:-\d+)?)$/.exec(family)
    if (claude && name.toLowerCase() === claude[1]) name += ' ' + claude[2].replace('-', '.')
    if (id === 'codex') name = name.replace(/^(GPT-[\d.]+)-/, '$1 ')
    models.set(family, { id: model.id.trim(), name: name || model.id.trim() })
  }
  return [...models.values()]
}

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import type { EventEmitter } from 'node:events'
import { accessSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { ProviderId } from '@shared/runtime/Providers'
import { readInstalledCli, systemDrive } from '../Persistence/ProviderFiles'
import { runProvider, setProviderExecutor, type ProviderProcess } from '../updates/ProviderLauncher'
import type { ProviderRequest } from '../updates/ProviderReleases'

/** Simulate release, download and CLI responses without replacing installation logic. */
export type TestProviderConfig = {
  version: string
  /** A null reading simulates Windows failing to report free space. */
  availableBytes: number | null
  hold: boolean
  holdRelease?: boolean
  holdVerification: boolean
  failure?: 'corrupt' | 'exit' | 'timeout' | 'release' | 'download' | null
  output?: string | null
  /** Existing CLI accounts are independent of the downloaded executable. */
  accounts: Partial<Record<ProviderId, 'signedIn' | 'signedOut' | 'error' | 'external'>>
  /** Pause Antigravity's two CLI checks independently of the release server. */
  holdAccount?: boolean
  holdModels?: boolean
  /** Override the models command's stdout, or use null to simulate a failed process. */
  antigravityModels?: string | null
  completeCodex?: boolean
}

/** Capture only the update controls and specially named test variables from the child environment. */
export type TestProviderLaunch = {
  path: string
  args: string[]
  timeout?: number
  windowsHide?: boolean
  variables: Record<string, string | undefined>
  DISABLE_AUTOUPDATER?: string
  AGY_CLI_DISABLE_AUTO_UPDATE?: string
  browserSuppressed?: boolean
  requests?: string[]
  stopped?: boolean
}

/** Simulate Windows pipes while exercising the real provider protocols, response parsing and cancellation. */
function testProcess(call: TestProviderLaunch, config: TestProviderConfig, events: EventEmitter): ProviderProcess {
  /** The executable, including any specific version picked by the launcher, must really exist. */
  accessSync(call.path)
  /** Match the executable independently of user-supplied launch arguments. */
  const id = basename(call.path) === 'codex.exe' ? 'codex' : basename(call.path) === 'claude.exe' ? 'claude' : 'antigravity'
  /** Most installation tests simulate existing CLI credentials. */
  const account = config.accounts[id] ?? 'signedIn'
  /** Allow output to be split across chunks and emitted before or after stdin. */
  const stdout = new PassThrough()
  /** Antigravity may print prompts on stderr. */
  const stderr = new PassThrough()
  /** Tests control both interactive completion and stalled verification. */
  const exit = Promise.withResolvers<number | null>()
  /** End both pipes before delivering the Windows exit code. */
  const finish = (code: number | null, output = '') => {
    stdout.end(output)
    stderr.end()
    exit.resolve(code)
  }
  /** Append a single Codex or Claude response or notification. */
  const send = (message: object) => stdout.write(JSON.stringify(message) + '\r\n')
  /** Only the pending browser flow receives the simulated callback. */
  const complete = () => {
    config.accounts.codex = 'signedIn'
    send({ method: 'account/login/completed', params: { loginId: 'active', success: true } })
  }
  /** Test only the CLI commands that were actually requested. */
  const command = call.args.at(-1)
  if (command === '--version') {
    /** Mirror each vendor's version string, including Windows line endings. */
    const version = id === 'codex' ? `codex-cli ${config.version}`
      : id === 'claude' ? `${config.version} (Claude Code)` : config.version
    /** Verification can be paused independently of account discovery. */
    const verify = () => finish(config.failure === 'timeout' ? null : config.failure === 'exit' ? 1 : 0,
      config.output ?? `${version}\r\n`)
    if (config.holdVerification) events.once('finish-verification', verify)
    else verify()
  } else if (command === '--help') finish(0)
  else if (command === 'logout') {
    config.accounts[id] = 'signedOut'
    finish(0)
  } else if (id === 'antigravity' && command === 'models') {
    /** agy emits structured model metadata only when requested before the subcommand. */
    const list = () => {
      if (config.antigravityModels === null || call.args.at(-3) !== '--output-format' || call.args.at(-2) !== 'json') {
        return finish(1, 'Private CLI diagnostic')
      }
      finish(0, config.antigravityModels ?? JSON.stringify({
        status: 'SUCCESS',
        command: { name: 'models', data: { models: [
          { id: 'gemini-4-neon-xhigh', label: 'Gemini Neon (XHigh)' },
          { id: 'gemini-4-neon-low', label: 'Gemini Neon (Low)' },
          { id: 'gemini-3.7-flash-high', label: 'Gemini 3.7 Flash (High)' },
          { id: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)' }
        ] } }
      }))
    }
    if (config.holdModels) events.once('finish-models', list)
    else list()
  } else if (command === '--json' || command === '--status') {
    /** CLI status distinguishes rejected checks from a genuine missing login. */
    const signedOut = account === 'signedOut'
    if (account === 'error') finish(2, 'Private CLI diagnostic')
    else if (id === 'claude') finish(signedOut ? 1 : 0, JSON.stringify(signedOut
      ? { loggedIn: false, authMethod: 'none' }
      : account === 'external' ? { loggedIn: true, authMethod: 'api_key', apiKeySource: 'ANTHROPIC_API_KEY' }
        : { loggedIn: true, authMethod: 'claude.ai', email: 'claude@example.com', subscriptionType: 'max' }))
    else if (account === 'external') finish(0, 'Signed in (Gemini API key).')
    else {
      /** Hold the response so the test can observe all three refreshing rows at once. */
      const status = () => finish(signedOut ? 1 : 0, signedOut ? 'Not signed in.' : 'Signed in as agy@example.com (Google OAuth).')
      if (config.holdAccount) events.once('finish-account', status)
      else status()
    }
  } else if (id === 'claude' && !call.args.includes('--print')) {
    stdout.write('Visit https://claude.')
    stdout.write('ai/oauth/authorize?state=abc\r\nPaste code: ')
  } else if (id === 'antigravity') {
    stderr.write('https://accounts.google.com/o/oauth2/auth?state=active&response_type=code&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback\r\n')
  }
  return {
    stdout, stderr, exit: exit.promise,
    stop: () => {
      call.stopped = true
      events.off('complete-codex', complete)
      finish(null)
    },
    write: (line) => {
      if (id === 'claude' && call.args.includes('--print')) {
        /** The SDK handshake alone returns the catalog. A user prompt must never be sent. */
        const request = JSON.parse(line)
        if (request.type !== 'control_request' || request.request.subtype !== 'initialize') return finish(1)
        send({ type: 'control_response', response: { request_id: request.request_id, subtype: 'success', response: { models: [
          { value: 'default', resolvedModel: 'claude-opus-5-6', displayName: 'Default (recommended)' },
          { value: 'opus[1m]', resolvedModel: 'claude-opus-5-6[1m]', displayName: 'Opus (1M context)' },
          { value: 'claude-opus-5-6', displayName: 'Opus 5.6' },
          { value: 'haiku', resolvedModel: 'claude-haiku-4-5-20251001', displayName: 'Haiku 4.5' },
          { value: 'gateway-test', displayName: 'Gateway Test' }
        ] } } })
        return
      }
      if (id !== 'codex') {
        if (line !== 'good-code' && line !== 'https://antigravity.google/oauth-callback?state=active&code=good-code') {
          finish(1, 'Private CLI diagnostic')
          return
        }
        config.accounts[id] = 'signedIn'
        finish(0)
        return
      }
      /** Record protocol choices without keeping any pasted codes. */
      const request = JSON.parse(line)
      ;(call.requests ??= []).push(request.method)
      if (request.method === 'initialized' || request.method === 'account/login/cancel') return
      if (request.method === 'account/login/start' && request.params.type === 'chatgpt') {
        events.once('complete-codex', complete)
        send({ id: request.id, result: { type: 'chatgpt', loginId: 'active', authUrl: 'https://auth.openai.com/oauth/authorize?state=abc' } })
        send({ method: 'account/login/completed', params: { loginId: 'unrelated', success: false } })
      } else if (request.method === 'model/list') {
        /** Page two repeats a model so counting unfiltered rows gives the wrong result. */
        const first = { model: 'gpt-6.3-astra', displayName: 'GPT-6.3-Astra' }
        if (request.params.cursor === 'next') {
          send({ id: request.id, result: { data: [first, { model: 'future', displayName: 'Future' }], nextCursor: null } })
        } else if (request.id === 2) {
          send({ id: request.id, result: { data: [
            first, { model: 'hidden', hidden: true, displayName: 'Hidden' }, { model: 'auto', displayName: 'Automatic' },
            { model: '', displayName: 'Blank' }, { model: 'gpt-5.5', displayName: 'GPT-5.5' }
          ], nextCursor: 'next' } })
        } else send({ id: request.id, error: { message: 'Missing cursor' } })
      } else if (request.method === 'account/read') {
        if (account === 'error') {
          send({ id: request.id, error: { code: -32603, message: 'Private CLI diagnostic' } })
          return
        }
        send({ id: request.id, result: { requiresOpenaiAuth: true, account: account === 'signedOut' ? null
          : account === 'external' ? { type: 'apiKey' } : { type: 'chatgpt', email: 'codex@example.com', planType: 'plus' } } })
      } else {
        if (request.method === 'account/logout') config.accounts.codex = 'signedOut'
        send({ id: request.id, result: {} })
      }
    }
  }
}

/** A small genuine Windows tar archive exercises the production extraction path. */
async function codexPackage(version: string, target: string): Promise<Buffer> {
  /** Build outside the managed provider tree so tests can check the published files independently. */
  const cwd = join(app.getPath('userData'), 'package')
  for (const file of ['bin/codex.exe', 'bin/codex-code-mode-host.exe', 'codex-path/rg.exe']) {
    await mkdir(join(cwd, file.split('/')[0]), { recursive: true })
    await writeFile(join(cwd, file), version)
  }
  await writeFile(join(cwd, 'codex-package.json'), JSON.stringify({ version, target, entrypoint: 'bin/codex.exe' }))
  await promisify(execFile)(join(process.env.SystemRoot!, 'System32', 'tar.exe'),
    ['-czf', 'fixture.tar.gz', 'bin', 'codex-path', 'codex-package.json'], { cwd, windowsHide: true })
  return readFile(join(cwd, 'fixture.tar.gz'))
}

/** Simulate disk space, HTTP and process execution while keeping real files in the test profile. */
export function createTestProviderRequest(): ProviderRequest {
  /** The test can advance the upstream version between update checks. */
  const config: TestProviderConfig = { version: '1.0.0', availableBytes: 2 * 1024 ** 3, hold: false, holdVerification: false, accounts: {} }
  // Each attempt reads the latest amount, independent of the test machine's disk usage.
  systemDrive.availableBytes = async () => {
    if (config.availableBytes === null) throw new Error('Disk space unavailable')
    return config.availableBytes
  }
  /** Observe which vendors were contacted and whether the app requested a binary. */
  const requests: string[] = []
  /** Capture the launcher's final arguments before simulating the Windows process. */
  const launches: TestProviderLaunch[] = []
  /** Use Electron's event emitter for test-only commands. */
  const events: EventEmitter = app
  events.on('test-provider-launches', (reply: (calls: TestProviderLaunch[]) => void) => reply(launches))
  // Exercise an ordinary launch through the managed path without exposing a renderer command.
  events.on('test-launch-provider', async (id: ProviderId, reply: (call: TestProviderLaunch) => void, fail: (error: unknown) => void) => {
    try {
      /** Use the activated installation, just as a future CLI operation would. */
      const cli = await readInstalledCli(id)
      await runProvider(id, cli!.path, ['--help'])
      reply(launches.at(-1)!)
    } catch (error) {
      fail(error)
    }
  })
  events.on('test-providers', (changes: Partial<TestProviderConfig>, reply: (urls: string[]) => void) => {
    Object.assign(config, changes)
    if (changes.completeCodex) events.emit('complete-codex')
    if (changes.holdRelease === false) events.emit('finish-release')
    if (changes.holdAccount === false) events.emit('finish-account')
    if (changes.holdModels === false) events.emit('finish-models')
    if (changes.holdVerification === false) events.emit('finish-verification')
    reply(requests)
  })
  setProviderExecutor((path, args, { env, timeout, windowsHide }) => {
    /** Capture only selected launch settings without exposing any inherited credentials. */
    const call: TestProviderLaunch = {
      path, args, timeout, windowsHide,
      variables: Object.fromEntries(Object.entries(env!).filter(([name]) => name.toUpperCase().startsWith('CTHULHU_TEST_LAUNCH_'))),
      browserSuppressed: env?.BROWSER === 'true',
      DISABLE_AUTOUPDATER: env?.DISABLE_AUTOUPDATER,
      AGY_CLI_DISABLE_AUTO_UPDATE: env?.AGY_CLI_DISABLE_AUTO_UPDATE
    }
    launches.push(call)
    return testProcess(call, config, events)
  })
  /** Generate the archive only when Codex is requested. */
  let archive: Buffer
  return async (url, { signal }) => {
    requests.push(url)
    if (config.holdRelease) await new Promise<void>((resolve) => events.once('finish-release', resolve))
    /** Match each vendor's published Windows metadata format. */
    const { version, hold, failure } = config
    if (failure === 'release') throw new TypeError('Network unavailable')
    /** Match the Windows architecture of the test process. */
    const arm = process.arch === 'arm64'
    /** The official Codex asset includes the Rust target triple. */
    const target = arm ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc'
    /** Windows archive name used in the release and download endpoints. */
    const name = `codex-package-${target}.tar.gz`
    /** Claude publishes a per-platform native executable. */
    const claude = `https://downloads.claude.ai/claude-code-releases/${version}`
    /** Google includes a numeric build ID in its binary path. */
    const agy = `https://storage.googleapis.com/antigravity-public/antigravity-cli/${version}-123/windows-${arm ? 'arm' : 'x64'}/cli_windows_${process.arch}.exe`
    if (url === 'https://api.github.com/repos/openai/codex/releases/latest') {
      archive = await codexPackage(version, target)
      /** The test package must pass the same hash check as a real download. */
      const digest = 'sha256:' + createHash('sha256').update(archive).digest('hex')
      return Response.json({ tag_name: `rust-v${version}`, assets: [{ name, digest, size: archive.length }] })
    }
    if (url === 'https://downloads.claude.ai/claude-code-releases/latest') return new Response(version)
    /** Two MiB makes a held download exactly half complete. */
    const bytes = url.endsWith('.tar.gz') ? archive : Buffer.alloc(2 * 1048576, 1)
    if (url === `${claude}/manifest.json`) {
      /** Claude's checksum and size come from the same manifest. */
      const checksum = createHash('sha256').update(bytes).digest('hex')
      return Response.json({ version, platforms: { [`win32-${process.arch}`]: { checksum, size: bytes.length } } })
    }
    if (url === `https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/windows_${arm ? 'arm64' : 'amd64'}.json`) {
      return Response.json({ version, url: agy, sha512: createHash('sha512').update(bytes).digest('hex') })
    }
    if (![agy, `${claude}/win32-${process.arch}/claude.exe`, `https://github.com/openai/codex/releases/download/rust-v${version}/${name}`].includes(url)) {
      throw new Error(`Unexpected provider request ${url}`)
    }
    if (failure === 'download') return new Response(null, { status: 503 })
    if (failure === 'corrupt') bytes[0] ^= 1
    return new Response(new ReadableStream({
      /** A held transfer stays pending until the real Cancel action aborts it. */
      start(controller) {
        controller.enqueue(hold ? bytes.subarray(0, bytes.length / 2) : bytes)
        if (hold) signal.addEventListener('abort', () => controller.error(signal.reason))
        else controller.close()
      }
    }), { headers: { 'Content-Length': String(bytes.length) } })
  }
}

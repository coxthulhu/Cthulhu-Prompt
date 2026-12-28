import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import type { EventEmitter } from 'node:events'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { ProviderId } from '@shared/runtime/Providers'
import { readInstalledCli, systemDrive } from '../Persistence/ProviderFiles'
import { launchProvider, setProviderExecutor } from '../updates/ProviderLauncher'
import type { ProviderRequest } from '../updates/ProviderReleases'

/** Simulate release, download and CLI responses without replacing installation logic. */
export type TestProviderConfig = {
  version: string
  /** A null reading simulates Windows failing to report free space. */
  availableBytes: number | null
  hold: boolean
  holdVerification: boolean
  failure?: 'corrupt' | 'exit' | 'timeout' | 'release' | 'download' | null
  output?: string | null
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
  const config: TestProviderConfig = { version: '1.0.0', availableBytes: 2 * 1024 ** 3, hold: false, holdVerification: false }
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
      await launchProvider(id, cli!.path, ['--help'])
      reply(launches.at(-1)!)
    } catch (error) {
      fail(error)
    }
  })
  events.on('test-providers', (changes: Partial<TestProviderConfig>, reply: (urls: string[]) => void) => {
    Object.assign(config, changes)
    if (changes.holdVerification === false) events.emit('finish-verification')
    reply(requests)
  })
  setProviderExecutor(async (path, args, { env, timeout, windowsHide }) => {
    await access(path)
    launches.push({
      path, args, timeout, windowsHide,
      variables: Object.fromEntries(Object.entries(env!).filter(([name]) => name.toUpperCase().startsWith('CTHULHU_TEST_LAUNCH_'))),
      DISABLE_AUTOUPDATER: env?.DISABLE_AUTOUPDATER,
      AGY_CLI_DISABLE_AUTO_UPDATE: env?.AGY_CLI_DISABLE_AUTO_UPDATE
    })
    if (config.holdVerification) await new Promise<void>((resolve) => events.once('finish-verification', resolve))
    if (config.failure === 'timeout') throw Object.assign(new Error('Timed out'), { killed: true })
    if (config.failure === 'exit') throw Object.assign(new Error('Private CLI output'), { code: 1 })
    /** Mirror each vendor's version string, including Windows line endings. */
    const version = basename(path) === 'codex.exe' ? `codex-cli ${config.version}`
      : basename(path) === 'claude.exe' ? `${config.version} (Claude Code)` : config.version
    return { stdout: config.output ?? `${version}\r\n` }
  })
  /** Generate the archive only when Codex is requested. */
  let archive: Buffer
  return async (url, { signal }) => {
    requests.push(url)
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

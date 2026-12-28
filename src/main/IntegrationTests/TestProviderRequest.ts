import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import type { EventEmitter } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { ProviderRequest } from '../updates/ProviderReleases'

/** Simulate releases and partial or corrupted transfers without replacing installation logic. */
export type TestProviderConfig = { version: string; hold: boolean; corrupt: boolean }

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

/** Replace provider HTTP only, keeping all on-disk operations in Playwright's temporary profile. */
export function createTestProviderRequest(): ProviderRequest {
  /** The test can advance the upstream version between update checks. */
  const config: TestProviderConfig = { version: '1.0.0', hold: false, corrupt: false }
  /** Observe which vendors were contacted and whether the app requested a binary. */
  const requests: string[] = []
  ;(app as EventEmitter).on('test-providers', (changes: Partial<TestProviderConfig>, reply: (urls: string[]) => void) => {
    Object.assign(config, changes)
    reply(requests)
  })
  /** Generate the archive only when Codex is requested. */
  let archive: Buffer
  return async (url, { signal }) => {
    requests.push(url)
    /** Match each vendor's published Windows metadata format. */
    const { version, hold, corrupt } = config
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
    if (corrupt) bytes[0] ^= 1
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

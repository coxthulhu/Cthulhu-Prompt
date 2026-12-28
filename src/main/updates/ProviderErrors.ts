import type { ExecFileException } from 'node:child_process'
import { providerNames, type ProviderId, type ProviderState } from '@shared/runtime/Providers'

/** Only messages written for the provider card may pass through to the renderer. */
export class ProviderError extends Error {}

/** Translate operating system and network failures in the context of the failed operation. */
export function providerErrorMessage(id: ProviderId, stage: ProviderState['stage'], error: unknown): string {
  if (error instanceof ProviderError) return error.message
  /** Identify the affected installation even when several checks run together. */
  const name = providerNames[id]
  /** Windows file operations and execFile report failures through these fields. */
  const { code, syscall, killed } = error as ExecFileException
  if (stage === 'Verifying') {
    return killed ? `${name} took too long to start. Try again.` : `The downloaded ${name} executable could not start.`
  }
  if (code === 'ENOSPC') return `There is not enough disk space to install ${name}.`
  if (code === 'EBUSY' || (code === 'EPERM' && (stage === 'Installing' || stage === 'Uninstalling'))) {
    return `Could not ${stage === 'Uninstalling' ? 'remove' : 'replace'} the ${name} files. Close any running ${name} processes and try again.`
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return `Windows denied access to the ${name} installation folder. Check its permissions.`
  }
  switch (stage) {
    case 'Checking':
      if (syscall) return `Could not access the ${name} installation folder. Check its permissions and try again.`
      return `Could not verify the latest ${name} release. Try again later.`
    case 'Downloading':
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        return `The ${name} download timed out. Try again.`
      }
      return `The ${name} download was interrupted. Check your internet connection and try again.`
    case 'Extracting':
      if (code === 'ENOENT' && syscall?.startsWith('spawn')) {
        return 'Could not find the Windows tar utility needed to extract Codex.'
      }
      if (code === 'ENOENT') return 'The Codex package is missing required files. Try again.'
      if (error instanceof SyntaxError) return 'The Codex package contains an invalid manifest. Try again.'
      return 'Could not extract the Codex package. Check your available disk space and try again.'
    case 'Uninstalling':
      return `Could not uninstall ${name}. Close any running ${name} processes and check folder permissions.`
    default:
      return `Could not install ${name}. Check your available disk space and folder permissions.`
  }
}

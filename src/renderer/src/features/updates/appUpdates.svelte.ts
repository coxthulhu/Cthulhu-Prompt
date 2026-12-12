import { tick } from 'svelte'
import type { AppUpdateState } from '@shared/runtime/AppUpdates'
import { popupActivity } from '@renderer/common/cthulhu-ui/dialogs/popupActivity.svelte'

/** Connects the main window's notification readiness to the updater. */
export const createAppUpdates = (canNotify: () => boolean) => {
  /** Renderer presentation state follows main while popup visibility remains local. */
  const updates = $state<{ snapshot: AppUpdateState | null; open: boolean }>({ snapshot: null, open: false })
  /** Immediate dismissal blocks reopen while its IPC acknowledgement is in flight. */
  let dismissed = $state(false)

  /** Requires successful discovery and an unobstructed application before notifying. */
  const shouldNotify = (): boolean => !!updates.snapshot &&
    (updates.snapshot.status === 'ready' ||
      (updates.snapshot.mode === 'portable' && updates.snapshot.status === 'available')) &&
    !updates.snapshot.notificationDismissed && !dismissed && !updates.open &&
    canNotify() && popupActivity.modalCount === 0

  // Side effect: subscribe before loading the snapshot so startup events cannot be missed.
  $effect(() => {
    /** An event received during the initial query takes precedence over its older snapshot. */
    let receivedEvent = false
    /** Ignore the outstanding initial query if the shell has unmounted. */
    let active = true
    /** Removes only this component's listener on unmount. */
    const unsubscribe = window.appUpdates.onChange((state) => {
      receivedEvent = true
      updates.snapshot = state
    })
    void window.appUpdates.getState().then((state) => {
      if (active && !receivedEvent) updates.snapshot = state
    })
    return () => { active = false; unsubscribe() }
  })

  // Side effect: let newly opened dialogs mount before making the final auto-open decision.
  $effect(() => {
    if (!shouldNotify()) return
    void tick().then(() => { if (shouldNotify()) updates.open = true })
  })

  return {
    updates,
    /** Closing a completed-update or portable notification silences this session. */
    dismiss: (): void => {
      if (updates.snapshot?.status !== 'ready' &&
        !(updates.snapshot?.mode === 'portable' && updates.snapshot.status === 'available')) return
      dismissed = true
      void window.appUpdates.dismiss()
    },
    /** Main owns download progress and enables installation only after completion. */
    download: (): void => {
      void window.appUpdates.download()
    },
    /** Explicit user consent starts restart preparation and its save-flushing effect. */
    install: (): void => {
      void window.appUpdates.install()
    }
  }
}

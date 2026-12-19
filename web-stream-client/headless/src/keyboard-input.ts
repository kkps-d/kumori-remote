// Forwards keys pressed while the stage (the element around the video) has focus.

import type { InputSender } from "./input-sender.ts"

// The Keyboard Lock API isn't in TypeScript's DOM types yet.
interface KeyboardLock {
  lock(): Promise<void>
  unlock(): void
}

/** Leaves the stage without sending the keys, since every other key, Tab included, goes to the remote computer. */
export const LEAVE_SHORTCUT = "Ctrl+Alt+Home"

/**
 * Sends key presses on the focusable stage as `KeyboardEvent.code`s; auto-repeat is sent as
 * more downs. Clicking the video focuses the stage. Releases everything when focus or the tab
 * is lost, since the matching key ups would never arrive. `onLeave` runs on the leave shortcut
 * and should move focus out of the stage.
 */
export function attachKeyboardInput(
  stage: HTMLElement,
  sender: InputSender,
  onLeave: () => void,
  shouldLetBrowserHandleEscape?: () => boolean,
  beforeLeavePointerLock?: () => void,
  onEscapeForwarded?: (held: boolean) => void,
): () => void {
  // In fullscreen, Keyboard Lock lets shortcuts like Alt+Tab and Esc reach the remote computer.
  // It needs a secure context, so it only works over HTTPS or localhost.
  const keyboard = (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard
  let keyboardLocked = false
  let lockAttempt = 0

  function onKey(event: KeyboardEvent) {
    // Keys without a physical code (some IME and virtual keyboard events) can't be injected.
    if (
      !event.code ||
      (event.code === "Escape" && !keyboardLocked && shouldLetBrowserHandleEscape?.())
    )
      return
    // Same as Remote Desktop's shortcut for leaving the session's keyboard.
    if (event.type === "keydown" && event.code === "Home" && event.ctrlKey && event.altKey) {
      event.preventDefault()
      // Ctrl and Alt already went down remotely, and their ups will land outside the stage.
      onEscapeForwarded?.(false)
      sender.releaseAll()
      if (document.pointerLockElement) {
        beforeLeavePointerLock?.()
        document.exitPointerLock()
      }
      onLeave()
      return
    }
    event.preventDefault()
    if (event.code === "Escape") onEscapeForwarded?.(event.type === "keydown")
    sender.key(event.code, event.type === "keydown")
  }

  function onPointerDown() {
    // The video's mousedown default is prevented, so focus doesn't move on its own.
    stage.focus({ preventScroll: true })
  }

  function onVisibilityChange() {
    if (document.hidden) {
      onEscapeForwarded?.(false)
      sender.releaseAll()
    }
  }

  function onBlur() {
    onEscapeForwarded?.(false)
    sender.releaseAll()
  }

  function onFullscreenChange() {
    if (!keyboard?.lock || !window.isSecureContext) return
    const id = ++lockAttempt
    if (document.fullscreenElement?.contains(stage)) {
      void keyboard.lock().then(
        () => {
          if (id === lockAttempt) keyboardLocked = true
        },
        () => {
          if (id === lockAttempt) keyboardLocked = false
        },
      )
    } else {
      keyboardLocked = false
      keyboard.unlock()
    }
  }

  stage.addEventListener("keydown", onKey)
  stage.addEventListener("keyup", onKey)
  stage.addEventListener("pointerdown", onPointerDown)
  stage.addEventListener("blur", onBlur)
  document.addEventListener("visibilitychange", onVisibilityChange)
  document.addEventListener("fullscreenchange", onFullscreenChange)
  onFullscreenChange()

  return () => {
    ++lockAttempt
    keyboardLocked = false
    onEscapeForwarded?.(false)
    stage.removeEventListener("keydown", onKey)
    stage.removeEventListener("keyup", onKey)
    stage.removeEventListener("pointerdown", onPointerDown)
    stage.removeEventListener("blur", onBlur)
    document.removeEventListener("visibilitychange", onVisibilityChange)
    document.removeEventListener("fullscreenchange", onFullscreenChange)
    if (keyboard?.unlock && window.isSecureContext) keyboard.unlock()
  }
}

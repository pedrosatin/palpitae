import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from 'react'
import {
  getBaseUiOverlays,
  loadBaseUiOverlays,
  type BaseUiOverlays,
} from '../../lib/loadBaseUiOverlays'
import { reloadPage } from '../../lib/chunkRecovery'
import ModalFallback from '../Modal/ModalFallback'

type MenuModule = BaseUiOverlays['Menu']

type PendingAction =
  | { type: 'pointer' }
  | { type: 'keyboard'; key: 'Enter' | ' ' | 'ArrowDown' | 'ArrowUp' }

const useIsomorphicLayoutEffect = typeof document !== 'undefined' ? useLayoutEffect : useEffect

interface LazyMenuProps {
  triggerClassName?: string
  triggerAriaLabel: string
  triggerRef?: RefObject<HTMLButtonElement | null>
  triggerChildren: ReactNode
  positionerClassName?: string
  popupClassName?: string
  align?: 'start' | 'center' | 'end'
  sideOffset?: number
  onOpenChange?: (open: boolean) => void
  renderItems: (Menu: MenuModule) => ReactNode
}

export default function LazyMenu({
  triggerClassName,
  triggerAriaLabel,
  triggerRef,
  triggerChildren,
  positionerClassName,
  popupClassName,
  align = 'start',
  sideOffset = 8,
  onOpenChange,
  renderItems,
}: LazyMenuProps) {
  const [overlays, setOverlays] = useState<BaseUiOverlays | null>(() => getBaseUiOverlays())
  const [waiting, setWaiting] = useState(false)
  const [failed, setFailed] = useState(false)
  const gestureRef = useRef(false)
  const loadedRef = useRef<BaseUiOverlays | null>(overlays)
  const mountedRef = useRef(true)
  const pointerActiveRef = useRef(false)
  const pointerReleaseTimerRef = useRef<number | null>(null)
  const pointerCleanupRef = useRef<(() => void) | null>(null)
  const hadFocusRef = useRef(false)
  const pendingActionRef = useRef<PendingAction | null>(null)
  const localTriggerRef = useRef<HTMLButtonElement | null>(null)

  const clearPointerWait = useCallback(() => {
    pointerCleanupRef.current?.()
    pointerCleanupRef.current = null
    if (pointerReleaseTimerRef.current !== null) {
      window.clearTimeout(pointerReleaseTimerRef.current)
      pointerReleaseTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearPointerWait()
    }
  }, [clearPointerWait])

  const setTriggerNode = useCallback(
    (node: HTMLButtonElement | null) => {
      localTriggerRef.current = node
      if (triggerRef) triggerRef.current = node
    },
    [triggerRef],
  )

  const commitLoaded = useCallback((mod: BaseUiOverlays) => {
    loadedRef.current = mod
    if (!mountedRef.current || pointerActiveRef.current) return
    setOverlays((current) => current ?? mod)
  }, [])

  const failLoading = useCallback(() => {
    if (!mountedRef.current) return
    const fromGesture = gestureRef.current
    gestureRef.current = false
    pendingActionRef.current = null
    setWaiting(false)
    if (fromGesture) setFailed(true)
  }, [])

  const startLoading = useCallback(
    (gesture: boolean) => {
      const cached = loadedRef.current ?? getBaseUiOverlays()
      if (cached) {
        commitLoaded(cached)
        return
      }
      if (gesture) {
        gestureRef.current = true
        setWaiting(true)
      }
      loadBaseUiOverlays().then(commitLoaded, failLoading)
    },
    [commitLoaded, failLoading],
  )

  const handlePointerDown = useCallback(() => {
    clearPointerWait()
    pointerActiveRef.current = true
    const release = () => {
      clearPointerWait()
      pointerReleaseTimerRef.current = window.setTimeout(() => {
        pointerReleaseTimerRef.current = null
        if (!pointerActiveRef.current) return
        pointerActiveRef.current = false
        const ready = loadedRef.current ?? getBaseUiOverlays()
        if (ready && mountedRef.current) {
          setOverlays((current) => current ?? ready)
        }
      }, 300)
    }
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    pointerCleanupRef.current = () => {
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
    }
    startLoading(true)
  }, [clearPointerWait, startLoading])

  const handleFocus = useCallback(() => {
    hadFocusRef.current = true
    startLoading(false)
  }, [startLoading])

  const handleBlur = useCallback(() => {
    hadFocusRef.current = false
  }, [])

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      const { key } = event
      const opens = key === 'Enter' || key === ' ' || key === 'ArrowDown' || key === 'ArrowUp'
      if (opens) {
        event.preventDefault()
        clearPointerWait()
        pointerActiveRef.current = false
        pendingActionRef.current = { type: 'keyboard', key }
      }
      startLoading(opens)
    },
    [clearPointerWait, startLoading],
  )

  const handleClick = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      clearPointerWait()
      pointerActiveRef.current = false
      pendingActionRef.current =
        event.detail === 0 ? { type: 'keyboard', key: 'Enter' } : { type: 'pointer' }
      startLoading(true)
    },
    [clearPointerWait, startLoading],
  )

  useIsomorphicLayoutEffect(() => {
    if (!overlays) return
    if (hadFocusRef.current && !pendingActionRef.current) {
      hadFocusRef.current = false
      localTriggerRef.current?.focus({ preventScroll: true })
    }
  }, [overlays])

  useEffect(() => {
    if (!overlays || !pendingActionRef.current) return
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled) return
      const action = pendingActionRef.current
      if (!action) return
      const shouldRestoreFocus = hadFocusRef.current
      pendingActionRef.current = null
      hadFocusRef.current = false
      const trigger = localTriggerRef.current
      if (!trigger) return
      if (action.type === 'pointer') {
        if (shouldRestoreFocus) trigger.focus({ preventScroll: true })
        trigger.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }),
        )
        return
      }
      trigger.focus({ preventScroll: true })
      trigger.dispatchEvent(
        new KeyboardEvent('keydown', { key: action.key, bubbles: true, cancelable: true }),
      )
      if (action.key === 'Enter' || action.key === ' ') {
        trigger.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }),
        )
      }
    })
    return () => {
      cancelled = true
    }
  }, [overlays])

  const closeFailure = useCallback(() => setFailed(false), [])

  const retryAfterFailure = useCallback(() => {
    setFailed(false)
    pendingActionRef.current = { type: 'keyboard', key: 'Enter' }
    loadBaseUiOverlays().then(commitLoaded, () => reloadPage())
  }, [commitLoaded])

  if (!overlays) {
    return (
      <>
        <button
          ref={setTriggerNode}
          type="button"
          className={triggerClassName}
          aria-label={triggerAriaLabel}
          aria-haspopup="menu"
          aria-expanded={false}
          aria-busy={waiting || undefined}
          onPointerDown={handlePointerDown}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          onClick={handleClick}
        >
          {triggerChildren}
        </button>
        {failed && (
          <ModalFallback
            failed
            onRetry={retryAfterFailure}
            onClose={closeFailure}
            openerRef={localTriggerRef}
          />
        )}
      </>
    )
  }

  const { Menu } = overlays

  return (
    <Menu.Root
      modal={false}
      onOpenChange={(open) => {
        onOpenChange?.(open)
      }}
    >
      <Menu.Trigger
        ref={setTriggerNode}
        className={triggerClassName}
        aria-label={triggerAriaLabel}
      >
        {triggerChildren}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className={positionerClassName} align={align} sideOffset={sideOffset}>
          <Menu.Popup className={popupClassName}>{renderItems(Menu)}</Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

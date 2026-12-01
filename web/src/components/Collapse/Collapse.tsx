import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import styles from './Collapse.module.css'

const useIsomorphicLayoutEffect = typeof document !== 'undefined' ? useLayoutEffect : useEffect
const FALLBACK_MS = 240
const MAX_SLOW_MS = 1400

interface CollapseProps {
  open: boolean
  appear?: boolean
  unmountOnExit?: boolean
  resizeKey?: string | number
  onExited?: () => void
  className?: string
  innerClassName?: string
  id?: string
  children: ReactNode
}

function isReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function readDurationMs(element: HTMLElement): number {
  const raw = getComputedStyle(element).transitionDuration
  if (!raw) return FALLBACK_MS
  let max = 0
  for (const part of raw.split(',')) {
    const trimmed = part.trim()
    if (trimmed.endsWith('ms')) {
      max = Math.max(max, parseFloat(trimmed) || 0)
    } else if (trimmed.endsWith('s')) {
      max = Math.max(max, (parseFloat(trimmed) || 0) * 1000)
    }
  }
  return max > 0 ? Math.ceil(max) + 40 : FALLBACK_MS
}

function waitForTransition(
  element: HTMLElement,
  properties: ReadonlySet<string>,
  onDone: () => void,
): () => void {
  let finished = false
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null
  let capTimer: ReturnType<typeof setTimeout> | null = null

  const finish = () => {
    if (finished) return
    finished = true
    cleanup()
    onDone()
  }

  const handleEnd = (event: TransitionEvent) => {
    if (event.target !== element || !properties.has(event.propertyName)) return
    finish()
  }

  const cleanup = () => {
    element.removeEventListener('transitionend', handleEnd)
    if (fallbackTimer !== null) clearTimeout(fallbackTimer)
    if (capTimer !== null) clearTimeout(capTimer)
  }

  element.addEventListener('transitionend', handleEnd)
  const waitMs = readDurationMs(element)
  fallbackTimer = setTimeout(() => {
    const running =
      typeof element.getAnimations === 'function'
        ? element.getAnimations().filter((animation) => animation.playState === 'running')
        : []
    if (running.length === 0) {
      finish()
      return
    }
    capTimer = setTimeout(finish, MAX_SLOW_MS)
    void Promise.allSettled(running.map((animation) => animation.finished)).then(finish)
  }, waitMs)

  return cleanup
}

export default function Collapse({
  open,
  appear = false,
  unmountOnExit = true,
  resizeKey,
  onExited,
  className,
  innerClassName,
  id,
  children,
}: CollapseProps) {
  const [mounted, setMounted] = useState(open || !unmountOnExit)
  const [collapsed, setCollapsed] = useState(!open && !unmountOnExit)
  if (open && !mounted) setMounted(true)

  const outerRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const onExitedRef = useRef(onExited)
  onExitedRef.current = onExited

  const startedOpenRef = useRef(open && !appear)
  const hasDomMountedRef = useRef(false)
  const wasOpenRef = useRef(open)
  const transitioningRef = useRef(false)
  const lastHeightRef = useRef(0)
  const prevResizeKeyRef = useRef(resizeKey)

  useEffect(() => {
    if (resizeKey === undefined || !mounted) return
    const inner = innerRef.current
    if (!inner || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (!transitioningRef.current && innerRef.current) {
        lastHeightRef.current = innerRef.current.offsetHeight
      }
    })
    observer.observe(inner)
    return () => observer.disconnect()
  }, [resizeKey, mounted])

  useIsomorphicLayoutEffect(() => {
    if (!mounted) {
      hasDomMountedRef.current = false
      wasOpenRef.current = false
      transitioningRef.current = false
      return
    }

    const outer = outerRef.current
    const inner = innerRef.current
    if (!outer || !inner) return

    const reduced = isReducedMotion()

    if (!hasDomMountedRef.current) {
      wasOpenRef.current = open

      if (!open) {
        hasDomMountedRef.current = true
        outer.style.height = '0px'
        outer.style.opacity = '0'
        outer.style.overflow = 'hidden'
        setCollapsed(true)
        return
      }

      if (startedOpenRef.current) {
        startedOpenRef.current = false
        hasDomMountedRef.current = true
        outer.style.height = ''
        outer.style.opacity = ''
        outer.style.overflow = ''
        lastHeightRef.current = inner.offsetHeight
        setCollapsed(false)
        return
      }

      setCollapsed(false)
      outer.style.transition = 'none'
      if (reduced) {
        outer.style.height = ''
        outer.style.overflow = ''
        outer.style.opacity = '0'
      } else {
        outer.style.height = '0px'
        outer.style.overflow = 'hidden'
        outer.style.opacity = '0'
      }

      let cancelWait: (() => void) | null = null
      const frame = requestAnimationFrame(() => {
        hasDomMountedRef.current = true
        transitioningRef.current = true
        outer.style.transition = ''
        void outer.offsetHeight
        if (!reduced) {
          outer.style.height = `${inner.scrollHeight}px`
        }
        outer.style.opacity = '1'
        const props = reduced ? new Set(['opacity']) : new Set(['height', 'opacity'])
        cancelWait = waitForTransition(outer, props, () => {
          transitioningRef.current = false
          outer.style.height = ''
          outer.style.opacity = ''
          outer.style.overflow = ''
          lastHeightRef.current = inner.offsetHeight
        })
      })

      return () => {
        cancelAnimationFrame(frame)
        cancelWait?.()
        transitioningRef.current = false
      }
    }

    if (open !== wasOpenRef.current) {
      wasOpenRef.current = open

      if (open) {
        setCollapsed(false)
        transitioningRef.current = true
        outer.style.transition = ''
        if (reduced) {
          outer.style.height = ''
          outer.style.overflow = ''
          outer.style.opacity = '1'
        } else {
          outer.style.overflow = 'hidden'
          outer.style.height = `${inner.scrollHeight}px`
          outer.style.opacity = '1'
        }
        const props = reduced ? new Set(['opacity']) : new Set(['height', 'opacity'])
        const cancelWait = waitForTransition(outer, props, () => {
          transitioningRef.current = false
          outer.style.height = ''
          outer.style.opacity = ''
          outer.style.overflow = ''
          lastHeightRef.current = inner.offsetHeight
        })
        return () => {
          cancelWait()
          transitioningRef.current = false
        }
      }

      transitioningRef.current = true
      outer.style.transition = ''
      if (reduced) {
        outer.style.opacity = '0'
      } else {
        if (outer.style.height === '' || outer.style.height === 'auto') {
          outer.style.height = `${outer.getBoundingClientRect().height}px`
          outer.style.overflow = 'hidden'
          void outer.offsetHeight
        } else {
          outer.style.overflow = 'hidden'
        }
        outer.style.height = '0px'
        outer.style.opacity = '0'
      }

      const props = reduced ? new Set(['opacity']) : new Set(['height', 'opacity'])
      const cancelWait = waitForTransition(outer, props, () => {
        transitioningRef.current = false
        if (unmountOnExit) {
          setMounted(false)
        } else {
          outer.style.height = '0px'
          outer.style.overflow = 'hidden'
          outer.style.opacity = '0'
          setCollapsed(true)
        }
        onExitedRef.current?.()
      })
      return () => {
        cancelWait()
        transitioningRef.current = false
      }
    }

    if (resizeKey !== undefined && resizeKey !== prevResizeKeyRef.current) {
      prevResizeKeyRef.current = resizeKey
      const scrollParent = outer.parentElement
      if (scrollParent && scrollParent.scrollTop > 0) {
        scrollParent.scrollTop = 0
      }
      const prevHeight = lastHeightRef.current
      const nextHeight = inner.scrollHeight
      lastHeightRef.current = nextHeight

      if (reduced || prevHeight <= 0 || Math.abs(prevHeight - nextHeight) <= 1) {
        outer.style.height = ''
        outer.style.overflow = ''
        return
      }

      transitioningRef.current = true
      outer.style.transition = 'none'
      outer.style.height = `${prevHeight}px`
      outer.style.overflow = 'hidden'
      void outer.offsetHeight
      outer.style.transition = ''
      outer.style.height = `${nextHeight}px`

      const cancelWait = waitForTransition(outer, new Set(['height']), () => {
        transitioningRef.current = false
        outer.style.height = ''
        outer.style.overflow = ''
        lastHeightRef.current = inner.offsetHeight
      })
      return () => {
        cancelWait()
        transitioningRef.current = false
      }
    }

    if (open && !transitioningRef.current) {
      lastHeightRef.current = inner.offsetHeight
    }
  }, [open, mounted, unmountOnExit, resizeKey])

  if (!mounted) return null

  return (
    <div
      ref={outerRef}
      id={id}
      className={className ? `${styles.collapse} ${className}` : styles.collapse}
      data-collapsed={collapsed ? 'true' : undefined}
    >
      <div
        ref={innerRef}
        className={innerClassName ? `${styles.inner} ${innerClassName}` : styles.inner}
      >
        {children}
      </div>
    </div>
  )
}

import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { recoverFromMissingChunk, resetChunkRecoveryForTest } from '../lib/chunkRecovery'
import { useBeforeUnloadWarning } from './useBeforeUnloadWarning'

function fireBeforeUnload() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('useBeforeUnloadWarning', () => {
  afterEach(() => {
    resetChunkRecoveryForTest()
  })

  it('enquanto ativo, a falta de chunk não recarrega a página sozinha', () => {
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload })
    const { rerender } = renderHook(({ active }) => useBeforeUnloadWarning(active), {
      initialProps: { active: true },
    })

    expect(recoverFromMissingChunk()).toBe(false)
    expect(reload).not.toHaveBeenCalled()

    rerender({ active: false })
    expect(recoverFromMissingChunk()).toBe(true)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('só pede confirmação enquanto ativo', () => {
    const { rerender, unmount } = renderHook(({ active }) => useBeforeUnloadWarning(active), {
      initialProps: { active: false },
    })
    expect(fireBeforeUnload()).toBe(false)

    rerender({ active: true })
    expect(fireBeforeUnload()).toBe(true)

    rerender({ active: false })
    expect(fireBeforeUnload()).toBe(false)

    rerender({ active: true })
    unmount()
    expect(fireBeforeUnload()).toBe(false)
  })
})

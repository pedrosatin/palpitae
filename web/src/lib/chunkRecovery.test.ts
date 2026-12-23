import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  holdAutoReload,
  installChunkRecovery,
  lazyWithReload,
  recoverFromMissingChunk,
  reloadPage,
  resetChunkRecoveryForTest,
  stallWhileReloading,
} from './chunkRecovery'

describe('recuperação de chunk ausente', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetChunkRecoveryForTest()
  })

  it('recarrega uma vez e, na falha seguinte depois da recarga, deixa o erro seguir', () => {
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload })

    expect(recoverFromMissingChunk()).toBe(true)
    expect(reload).toHaveBeenCalledOnce()

    resetChunkRecoveryForTest({ reload, recentReload: true })
    expect(recoverFromMissingChunk()).toBe(false)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('várias falhas antes de a página descarregar pedem uma recarga só', () => {
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload })

    expect(recoverFromMissingChunk()).toBe(true)
    expect(recoverFromMissingChunk()).toBe(true)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('volta a recarregar sozinha quando a última recarga ficou para trás', () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T12:00:00Z') })
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload, recentReload: true })
    expect(recoverFromMissingChunk()).toBe(false)

    vi.setSystemTime(new Date('2026-12-01T12:01:01Z'))
    expect(recoverFromMissingChunk()).toBe(true)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('sem sessionStorage não recarrega sozinha, para não entrar em laço', () => {
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError')
    })

    expect(recoverFromMissingChunk()).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('o botão de recarregar recarrega sempre e conta para a guarda', () => {
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload, recentReload: true })

    reloadPage()
    expect(reload).toHaveBeenCalledOnce()

    resetChunkRecoveryForTest({ reload })
    reloadPage()
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('o evento vite:preloadError recarrega uma vez sem engolir o erro', () => {
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload })
    installChunkRecovery()

    const event = new Event('vite:preloadError', { cancelable: true })
    window.dispatchEvent(event)
    window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }))

    expect(reload).toHaveBeenCalledOnce()
    expect(event.defaultPrevented).toBe(false)
  })

  it('stallWhileReloading rejeita com o erro original quando a guarda impede', async () => {
    resetChunkRecoveryForTest({ reload: vi.fn(), recentReload: true })
    const error = new TypeError('Failed to fetch dynamically imported module')

    await expect(stallWhileReloading(error)).rejects.toBe(error)
  })

  it('com trabalho não salvo, não recarrega sozinha e deixa o erro seguir', async () => {
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload })
    const release = holdAutoReload()
    const error = new TypeError('Failed to fetch dynamically imported module')

    await expect(stallWhileReloading(error)).rejects.toBe(error)
    expect(reload).not.toHaveBeenCalled()

    release()
    release()
    expect(recoverFromMissingChunk()).toBe(true)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('se a página não descarrega, a espera vira erro e a falha seguinte não fica presa', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T12:00:00Z') })
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload })
    const error = new TypeError('Failed to fetch dynamically imported module')

    const waiting = stallWhileReloading(error)
    const outcome = expect(waiting).rejects.toBe(error)
    expect(reload).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(5_000)
    await outcome

    await expect(stallWhileReloading(error)).rejects.toBe(error)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('falha provocada pela saída da página não desfaz a navegação', () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T12:00:00Z') })
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload })
    installChunkRecovery()

    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }))
    vi.advanceTimersByTime(9_999)
    expect(reload).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('saída cancelada seguida de edição desiste da recarga e devolve o erro', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T12:00:00Z') })
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload })
    installChunkRecovery()
    const error = new TypeError('Failed to fetch dynamically imported module')

    window.dispatchEvent(new Event('beforeunload'))
    const outcome = stallWhileReloading(error).catch((reason: unknown) => reason)
    holdAutoReload()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await outcome).toBe(error)
    expect(reload).not.toHaveBeenCalled()
  })

  it('nova tentativa de saída reinicia a espera da recarga adiada', () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T12:00:00Z') })
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload })
    installChunkRecovery()

    window.dispatchEvent(new Event('beforeunload'))
    recoverFromMissingChunk()
    vi.advanceTimersByTime(9_000)
    window.dispatchEvent(new Event('beforeunload'))
    vi.advanceTimersByTime(9_999)
    expect(reload).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('lazyWithReload só importa quando a rota renderiza', () => {
    const load = vi.fn(() => Promise.resolve({ default: () => null }))
    lazyWithReload(load)
    expect(load).not.toHaveBeenCalled()
  })
})

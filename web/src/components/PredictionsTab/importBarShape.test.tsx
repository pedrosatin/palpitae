import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { groupsListQueryOptions } from '../../lib/groupsList'
import { readVisitShape, writeVisitShape } from '../../lib/visitShape'
import { IMPORT_BAR, importBarScope, useImportBarShape } from './importBarShape'
import PredictionsImportBar from './PredictionsImportBar'

afterEach(() => localStorage.clear())

const base: ComponentProps<typeof PredictionsImportBar> = {
  groupId: 'a',
  userId: 'u',
  otherGroups: [],
  importOptions: [],
  importPending: false,
  importCompleted: false,
  importFeedback: null,
  importedFromName: null,
  importExpanded: false,
  importSourceId: '',
  setImportSourceId: vi.fn(),
  importing: false,
  handleImport: vi.fn(),
  setImportExpanded: vi.fn(),
}

function renderBar(props: Partial<typeof base>, listed = true) {
  const client = new QueryClient()
  if (listed)
    client.setQueryData(groupsListQueryOptions('u').queryKey, {
      groups: [],
      matched_invite_group_id: null,
    })
  render(
    <QueryClientProvider client={client}>
      <PredictionsImportBar {...base} {...props} />
    </QueryClientProvider>,
  )
}

const saved = () => readVisitShape(importBarScope('a')).importBar

describe('forma da barra de importar', () => {
  it('sem a lista de grupos, não sobrescreve o que já sabia', () => {
    writeVisitShape(importBarScope('a'), { importBar: IMPORT_BAR.link })
    renderBar({}, false)
    expect(saved()).toBe(IMPORT_BAR.link)
  })

  it('grava o aviso de importado mesmo com a mensagem transitória na tela', () => {
    renderBar({
      importCompleted: true,
      importFeedback: { kind: 'ok', message: '1 palpite já bloqueado foi ignorado.' },
    })
    expect(saved()).toBe(IMPORT_BAR.info)
  })

  it('não usa a forma de um grupo no outro nem um valor desconhecido', () => {
    writeVisitShape(importBarScope('a'), { importBar: IMPORT_BAR.selector })
    writeVisitShape(importBarScope('c'), { importBar: 9 })
    const client = new QueryClient()
    const { result, rerender } = renderHook(({ id }) => useImportBarShape(id, 'u'), {
      initialProps: { id: 'a' },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    })
    expect(result.current).toBe(IMPORT_BAR.selector)
    rerender({ id: 'b' })
    expect(result.current).toBe(IMPORT_BAR.none)
    rerender({ id: 'c' })
    expect(result.current).toBe(IMPORT_BAR.none)
  })
})

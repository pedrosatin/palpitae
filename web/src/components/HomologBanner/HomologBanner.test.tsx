import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import HomologBanner from './HomologBanner'

describe('HomologBanner', () => {
  it('mostra a faixa no build da homologação', () => {
    render(<HomologBanner enabled />)
    expect(screen.getByTestId('homolog-banner')).toHaveTextContent('HOMOLOGAÇÃO')
  })

  it('não renderiza nada no build da produção', () => {
    const { container } = render(<HomologBanner enabled={false} />)
    expect(container).toBeEmptyDOMElement()
  })
})

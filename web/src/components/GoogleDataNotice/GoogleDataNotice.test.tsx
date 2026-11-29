import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import GoogleDataNotice from './GoogleDataNotice'

describe('GoogleDataNotice', () => {
  it('explica o que o Google envia, o que não é publicado e quem vê os palpites', () => {
    render(<GoogleDataNotice />)
    const text = screen.getByText(/precisa de uma conta Google/)
    expect(text).toHaveTextContent(
      'O Google envia ao Palpitae seu nome, e-mail, foto de perfil e o identificador da conta.',
    )
    expect(text).toHaveTextContent('Nada é publicado na sua conta Google')
    expect(text).toHaveTextContent('seus palpites só aparecem para quem participa dos seus grupos')
  })

  it('liga para a política de privacidade', () => {
    render(<GoogleDataNotice />)
    expect(screen.getByRole('link', { name: 'Como usamos seus dados' })).toHaveAttribute(
      'href',
      '/privacidade',
    )
  })
})

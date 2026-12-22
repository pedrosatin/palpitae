const segmenter =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('pt-BR', { granularity: 'grapheme' })
    : null

/**
 * Separa o texto em grafemas, o que a pessoa vê como um caractere. Um emoji com
 * ZWJ (👨‍👩‍👧) ou uma bandeira (🇧🇷) conta como um só. Sem `Intl.Segmenter`, separa
 * por code point.
 */
export function graphemes(text: string): string[] {
  if (!segmenter) return Array.from(text)
  return Array.from(segmenter.segment(text), ({ segment }) => segment)
}

export function capitalize(text: string): string {
  const [first = '', ...rest] = graphemes(text)
  return first.toUpperCase() + rest.join('')
}

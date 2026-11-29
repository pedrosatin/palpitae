import {
  ASH,
  FONT,
  LIME,
  PAD,
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  stripScheme,
} from './shareCardParts'

/** Largura útil do rodapé (cartão menos as duas margens). */
export const GROUP_LINK_FOOTER_MAX_WIDTH = SHARE_CARD_WIDTH - PAD * 2

const FOOTER_LINK_FONT_MAX = 36
const FOOTER_LINK_FONT_MIN = 22

/**
 * Parte o link em duas linhas sem perder caracteres. Prefere quebrar depois
 * de `/`; se não houver barra útil, parte no meio.
 */
export function splitFooterLink(label: string): [string, string] {
  if (!label.includes('/')) {
    const mid = Math.ceil(label.length / 2)
    return [label.slice(0, mid), label.slice(mid)]
  }
  const parts = label.split('/')
  let best = 1
  let bestScore = Number.POSITIVE_INFINITY
  for (let i = 1; i < parts.length; i++) {
    const left = parts.slice(0, i).join('/')
    const right = parts.slice(i).join('/')
    if (!left || !right) continue
    const score = Math.abs(left.length - right.length)
    if (score < bestScore) {
      best = i
      bestScore = score
    }
  }
  return [parts.slice(0, best).join('/') + '/', parts.slice(best).join('/')]
}

interface FooterLinkLayout {
  fontSize: number
  lines: [string] | [string, string]
}

/**
 * Escolhe tamanho de fonte e uma ou duas linhas para o link caber na largura
 * útil, sem truncar. Reduz a fonte até o mínimo se as duas linhas ainda
 * estourarem.
 */
export function layoutFooterLink(
  measure: (text: string, fontSize: number) => number,
  label: string,
  maxWidth: number = GROUP_LINK_FOOTER_MAX_WIDTH,
): FooterLinkLayout {
  for (let fontSize = FOOTER_LINK_FONT_MAX; fontSize >= FOOTER_LINK_FONT_MIN; fontSize -= 1) {
    if (measure(label, fontSize) <= maxWidth) {
      return { fontSize, lines: [label] }
    }
    const [left, right] = splitFooterLink(label)
    if (measure(left, fontSize) <= maxWidth && measure(right, fontSize) <= maxWidth) {
      return { fontSize, lines: [left, right] }
    }
  }
  const [left, right] = splitFooterLink(label)
  return { fontSize: FOOTER_LINK_FONT_MIN, lines: [left, right] }
}

/**
 * Rodapé dos cartões de marco e de placar improvável: chamada para trazer a
 * galera e o link do grupo em lime, ou o domínio quando não há link.
 */
export function drawGroupLinkFooter(
  ctx: CanvasRenderingContext2D,
  data: { groupLink: string | null; domain: string },
): void {
  const W = SHARE_CARD_WIDTH
  const H = SHARE_CARD_HEIGHT
  const label = data.groupLink ? stripScheme(data.groupLink) : data.domain
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = ASH
  ctx.font = `500 30px ${FONT}`
  ctx.fillText('traga a galera pro bolão', W / 2, H - 120)

  const layout = layoutFooterLink((text, fontSize) => {
    ctx.font = `700 ${fontSize}px ${FONT}`
    return ctx.measureText(text).width
  }, label)
  ctx.fillStyle = LIME
  ctx.font = `700 ${layout.fontSize}px ${FONT}`
  if (layout.lines.length === 1) {
    ctx.fillText(layout.lines[0], W / 2, H - 55)
  } else {
    ctx.fillText(layout.lines[0], W / 2, H - 78)
    ctx.fillText(layout.lines[1], W / 2, H - 42)
  }
}

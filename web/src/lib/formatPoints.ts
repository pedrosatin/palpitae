const pointsFormat = new Intl.NumberFormat('pt-BR')

export function formatPoints(points: number): string {
  return pointsFormat.format(points)
}

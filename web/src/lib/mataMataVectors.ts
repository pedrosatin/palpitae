type MataMataSide = 'home' | 'away'

type MataMataScorePair = {
  home: number
  away: number
}

type MataMataRole = 'leg1' | 'leg2' | 'single' | null

export type MataMataVectorInput = {
  role: MataMataRole
  decidesOnPenalties: boolean
  home: number
  away: number
  leg1: MataMataScorePair | null
  penaltyWinner: MataMataSide | null
}

export type MataMataVectorExpected = {
  predictedClassified: MataMataSide | null
  predictedTieScore: MataMataScorePair | null
  penaltyPickNeeded: boolean
}

export type MataMataVectorCase = {
  name: string
  input: MataMataVectorInput
  expected: MataMataVectorExpected
}

export type MataMataVectorsFile = {
  cases: MataMataVectorCase[]
}

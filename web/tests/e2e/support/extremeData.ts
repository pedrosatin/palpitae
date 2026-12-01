import type { Match } from '../../../src/components/MatchCard/types.ts'
import type { RoundStanding } from '../../../src/hooks/useRoundStandings.ts'
import type { GroupMember } from '../../../src/lib/groupMembers.ts'
import { DEMO, demoData, type DemoData } from './demoData.ts'

type Extreme<T> = { value: T; origin: string }

const CATALOG = 'CATALOG.md (break-ui)'
const PEOPLE = `${CATALOG}, People and names`
const DISPLAY_NAME =
  'display_name vem do Google: sem limite encontrado (api/src/groups/membership.ts:68)'
const GROUP_NAME = 'nome do grupo: 2 a 30 caracteres (api/src/groups/groupName.ts:29)'
const MAX_MEMBERS = 'max_members <= 50 (api/migrations/0001_initial_schema.sql:68)'
const MAX_POINTS = 'até 10 pontos por jogo (api/src/groups/writeSchemas.ts:19)'

function crest(shortName: string, height = 40) {
  const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 ${height}"><path fill="#355a76" d="M4 4h32v${height - 20}L20 ${height - 2} 4 ${height - 16}z"/><text x="20" y="22" text-anchor="middle" fill="white" font-family="sans-serif" font-size="11">${shortName}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(badge)}`
}

const LONG_CLUB = `nome real de clube europeu; ${PEOPLE}, "Konstantin Oberhauser-Wettstein" (longo e composto)`

export const WORST_TEAMS: Extreme<[name: string, short: string]>[] = [
  { value: ['Borussia Mönchengladbach', 'BMG'], origin: LONG_CLUB },
  { value: ['Wolverhampton Wanderers', 'WOL'], origin: LONG_CLUB },
  {
    value: ['Internazionale', 'INT'],
    origin: `nome real (Inter de Milão); ${CATALOG}, Labels, "Benachrichtigungseinstellungen" (uma palavra só)`,
  },
  {
    value: ['Brighton & Hove Albion', 'BHA'],
    origin: `nome real; ${CATALOG}, Labels, "&amp;" (escape)`,
  },
  {
    value: ['Paris Saint-Germain', 'PSG'],
    origin: `nome real; ${PEOPLE}, "Aleksandra Wiśniewska-Kowalczyk" (hífen quebra a linha)`,
  },
  { value: ['Sheffield Wednesday', 'SHW'], origin: LONG_CLUB },
  {
    value: ['1. FC Heidenheim 1846', 'HDH'],
    origin: `nome real; ${CATALOG}, Labels, pontuação e números no nome`,
  },
  {
    value: ['Atlético Madrid', 'ATM'],
    origin: `nome real; ${PEOPLE}, "Ólafur Darri Ólafsson" (acento)`,
  },
  { value: ['Nottingham Forest', 'NFO'], origin: LONG_CLUB },
  { value: ['Queens Park Rangers', 'QPR'], origin: LONG_CLUB },
  { value: ['Eintracht Frankfurt', 'SGE'], origin: LONG_CLUB },
  { value: ['Deportivo Alavés', 'ALA'], origin: LONG_CLUB },
  { value: ['West Bromwich Albion', 'WBA'], origin: LONG_CLUB },
  { value: ['Rayo Vallecano', 'RAY'], origin: LONG_CLUB },
  { value: ['Olympique Lyonnais', 'OL'], origin: LONG_CLUB },
  { value: ['Real Sociedad', 'RSO'], origin: LONG_CLUB },
  { value: ['Bayer Leverkusen', 'B04'], origin: LONG_CLUB },
  { value: ['AFC Bournemouth', 'BOU'], origin: LONG_CLUB },
  { value: ['Borussia Dortmund', 'BVB'], origin: LONG_CLUB },
  { value: ['Celta de Vigo', 'CEL'], origin: LONG_CLUB },
]

export const MISSING_CREST: Extreme<string> = {
  value: '/escudo-inexistente.png',
  origin: `${CATALOG}, Images and media, "Avatar URL that 404s"`,
}

export const WORST_PEOPLE: Extreme<string>[] = [
  {
    value: '👩🏽‍💻 Aleksandra Wiśniewska-Kowalczyk',
    origin: `${PEOPLE}, "👩🏽‍💻 Priya" (emoji ZWJ) e "Aleksandra Wiśniewska-Kowalczyk"; ${DISPLAY_NAME}`,
  },
  {
    value: 'Christopher Alexander Montgomery III',
    origin: `${PEOPLE}, "Christopher Alexander Montgomery III" (sufixo)`,
  },
  { value: '👨‍👩‍👧‍👦 Família Souza', origin: `${PEOPLE}, "👩🏽‍💻 Priya" (emoji ZWJ de família)` },
  {
    value: 'ba***@northwind-industries-holdings.example.com',
    origin: `e-mail mascarado quando falta nome (api/src/groups/membership.ts:68); ${CATALOG}, Emails, "bartholomew.fitzgerald@northwind-industries-holdings.example.com"`,
  },
  { value: 'J', origin: `${PEOPLE}, "J" (uma letra)` },
  { value: '🇧🇷 Zé', origin: `${PEOPLE}, "🦊 Fox" (emoji primeiro; bandeira tem dois code points)` },
  {
    value: 'João Pedro de Souza Filho',
    origin: `${PEOPLE}, sufixo (Jr, Sr, II, III), em português`,
  },
  { value: 'Đặng Thị Ngọc Hân', origin: `${PEOPLE}, "Đặng Thị Ngọc Hân" (diacríticos empilhados)` },
  { value: '王秀英', origin: `${PEOPLE}, "王秀英" (CJK, uma palavra)` },
  { value: "Seán O'Brien-Ó Súilleabháin", origin: `${PEOPLE}, "Seán O'Brien-Ó Súilleabháin"` },
  {
    value: 'María José de la Cruz y Fernández',
    origin: `${PEOPLE}, "María José de la Cruz y Fernández" (partículas)`,
  },
  { value: 'dana', origin: `${PEOPLE}, "dana" (minúsculas)` },
  { value: '  Sam   Lee ', origin: `${PEOPLE}, "  Sam   Lee " (espaços sobrando)` },
  { value: 'Ólafur Darri Ólafsson', origin: `${PEOPLE}, "Ólafur Darri Ólafsson"` },
  { value: 'Ana', origin: `${PEOPLE}, "Jo" (nome curto)` },
]

export const WORST_REQUESTS: Extreme<string>[] = [
  {
    value: 'Konstantin Oberhauser-Wettstein',
    origin: `${PEOPLE}, "Konstantin Oberhauser-Wettstein"; ${DISPLAY_NAME}`,
  },
  {
    value: 'op***@sub.department.region.example.test',
    origin: `e-mail mascarado (api/src/groups/membership.ts:68); ${CATALOG}, Emails, "ops@sub.department.region.example.test"`,
  },
  { value: '🏳️‍🌈 Alex', origin: `${PEOPLE}, emoji ZWJ de bandeira` },
]

export const WORST_GROUP_NAMES: Extreme<string>[] = [
  { value: 'Resenha Futebol Clube Paulista', origin: `${GROUP_NAME}, no limite` },
  {
    value: '#BolãoDosCriasRumoAoHexa2026!!',
    origin: `${GROUP_NAME}, no limite e sem espaço; ${CATALOG}, Labels, "Benachrichtigungseinstellungen"`,
  },
  { value: '⚽🍻 Bolão do Bar do Zé 2025 🏆', origin: `${GROUP_NAME}, no limite e com emoji` },
]

export const WORST_COUNTS = {
  members: { value: 50, origin: MAX_MEMBERS },
  totalPoints: { value: 3800, origin: `${MAX_POINTS} x 380 jogos de uma liga de 20 times` },
  exactHits: { value: 380, origin: 'um exato por jogo, 380 jogos de uma liga de 20 times' },
  roundPoints: { value: 100, origin: `${MAX_POINTS} x 10 jogos da rodada` },
  positionChange: { value: 49, origin: `${MAX_MEMBERS}: do último ao primeiro` },
  streak: { value: 38, origin: 'rodadas de uma liga de 20 times' },
  pickers: {
    value: 14,
    origin: 'acima das 12 iniciais que a aba Grupo mostra (GroupPicksPresence.tsx:16)',
  },
} satisfies Record<string, Extreme<number>>

const fillerFirst = ['Ana Clara', 'Bruno', 'Camila', 'Diego', 'Eduarda', 'Felipe', 'Gabriela']
const fillerLast = ['Almeida', 'Barbosa', 'Cardoso', 'Dias', 'Esteves', 'Ferreira', 'Gomes', 'Lima']

function memberId(index: number, base: DemoData) {
  return base.members[index]?.user_id ?? `pior-caso-${index + 1}`
}

/**
 * Pior caso realista para o `break-ui`: nomes longos, emoji ZWJ, e-mail mascarado,
 * 50 membros e contagens no limite da API. A origem de cada valor está nas tabelas
 * exportadas acima.
 */
export function worstCaseData(): DemoData {
  const base = demoData()
  const { at } = base
  const {
    members: total,
    totalPoints,
    exactHits,
    roundPoints,
    positionChange,
    streak,
    pickers,
  } = WORST_COUNTS
  const user = { ...base.user, nickname: WORST_PEOPLE[0].value }
  const competition = { ...base.competition, name: 'UEFA Europa League' }

  const names = Array.from({ length: total.value }, (_, index) => {
    const extreme = WORST_PEOPLE[index]?.value
    if (extreme !== undefined) return extreme
    const filler = index - WORST_PEOPLE.length
    return `${fillerFirst[filler % fillerFirst.length]} ${fillerLast[filler % fillerLast.length]}`
  })
  const tallAvatar = crest('ALTA', 4000)
  const members: GroupMember[] = names.map((display_name, index) => ({
    user_id: index === 0 ? user.id : memberId(index, base),
    display_name,
    total_points: totalPoints.value - index * 73,
    exact_hits: Math.max(0, exactHits.value - index * 7),
    role: index === 0 ? 'owner' : 'member',
    avatar_url: index === 3 ? tallAvatar : index === 5 ? MISSING_CREST.value : null,
    joined_at: at(-480 + index),
  }))

  const standings: RoundStanding[] = members.map((member, index) => ({
    user_id: member.user_id,
    round_points: index === 0 ? roundPoints.value : (index * 13) % roundPoints.value,
    position_change:
      index === 0 ? positionChange.value : index === 1 ? -positionChange.value : (index % 5) - 2,
    streak: index === 0 ? streak.value : index % 6,
    exact_hits: member.exact_hits,
    ...(index === 0 ? { unlikely_exact: true } : {}),
  }))

  const rounds = base.rounds.map((round) =>
    round.map((match, index): Match => {
      const [homeName, homeShort] = WORST_TEAMS[index * 2].value
      const [awayName, awayShort] = WORST_TEAMS[index * 2 + 1].value
      return {
        ...match,
        home_team_id: homeShort,
        home_team_name: homeName,
        home_team_short_name: homeShort,
        home_team_logo: crest(homeShort),
        away_team_id: awayShort,
        away_team_name: awayName,
        away_team_short_name: awayShort,
        away_team_logo: index === 2 ? MISSING_CREST.value : crest(awayShort),
      }
    }),
  )
  const [previous, current] = rounds

  const [ownerName, memberName, finishedName] = WORST_GROUP_NAMES.map(({ value }) => value)
  const nameById: Record<string, string> = {
    [DEMO.ownerGroupId]: ownerName,
    [DEMO.memberGroupId]: memberName,
    [DEMO.finishedGroupId]: finishedName,
  }
  const groups = base.groups.map((group) => ({
    ...group,
    name: nameById[group.id] ?? group.name,
    competition_name: group.id === DEMO.finishedGroupId ? 'Brasileirão 2025' : competition.name,
    member_count: total.value,
    user_position: group.id === DEMO.ownerGroupId ? 1 : total.value,
    user_points:
      group.id === DEMO.ownerGroupId ? totalPoints.value : members[total.value - 1].total_points,
  }))

  const requests = WORST_REQUESTS.map(({ value }, index) => ({
    id: `pedido-${index + 1}`,
    user_id: `pior-caso-pedido-${index + 1}`,
    display_name: value,
    avatar_url: null,
    created_at: at(-12 + index),
  }))

  return {
    ...base,
    user,
    competition,
    members,
    standings,
    rounds,
    previous,
    current,
    groups,
    requests,
    saved: { ...base.saved, match_id: current[1].id },
    podium: [
      {
        position: 1,
        display: members[1].display_name,
        points: members[0].total_points,
        is_you: false,
      },
      {
        position: 2,
        display: members[0].display_name,
        points: members[1].total_points,
        is_you: true,
      },
      {
        position: 3,
        display: members[3].display_name,
        points: members[2].total_points,
        is_you: false,
      },
    ],
    openPickers: members.slice(1, 1 + pickers.value).map(({ user_id }) => user_id),
  }
}

/**
 * Tudo com contagem 1: um grupo, um membro, um pedido de entrada e um jogo por
 * rodada, já palpitado. Cobre os textos no singular.
 */
export function oneData(): DemoData {
  const base = demoData()
  const rounds = base.rounds.map((round) => round.slice(0, 1))
  const [previous, current] = rounds
  const members = [{ ...base.members[0], total_points: 1, exact_hits: 1 }]
  return {
    ...base,
    members,
    standings: [{ user_id: base.user.id, round_points: 1, position_change: 0, streak: 1 }],
    rounds,
    previous,
    current,
    groups: base.groups.slice(0, 1).map((group) => ({
      ...group,
      member_count: 1,
      user_points: 1,
      exact_hits: 1,
    })),
    requests: base.requests.slice(0, 1),
    saved: { ...base.saved, match_id: current[0].id },
    podium: null,
    openPickers: [base.user.id],
  }
}

/**
 * Listas vazias: Meus grupos sem grupo e, aberto pelo link, um grupo novo sem
 * jogos, só com quem criou, sem pedidos e sem rodada no ranking.
 */
export function emptyData(): DemoData {
  const base = demoData()
  return {
    ...base,
    members: [{ ...base.members[0], total_points: 0, exact_hits: 0 }],
    standings: [],
    rounds: [[], [], []],
    previous: [],
    current: [],
    groups: base.groups.slice(0, 1).map((group) => ({
      ...group,
      member_count: 1,
      user_position: null,
      user_points: 0,
      exact_hits: 0,
    })),
    requests: [],
    saved: { ...base.saved, match_id: '' },
    podium: null,
    openPickers: [],
    unlistedGroupIds: [DEMO.ownerGroupId],
  }
}

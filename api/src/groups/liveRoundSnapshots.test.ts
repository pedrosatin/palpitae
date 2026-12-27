import { Hono } from 'hono'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signJwt } from '../auth/jwt'
import { calculatePoints } from '../matches/scoring'
import { countD1Calls } from '../matches/callBudget'
import { createSqliteD1 } from '../testing/sqliteD1'
import type { AppContext } from '../types'
import {
  computeLivePartialStandings,
  readLivePartial,
  refreshLiveRoundSnapshots,
} from './liveRoundSnapshots'
import { groupsRouter } from './router'

const handles: ReturnType<typeof createSqliteD1>['sqlite'][] = []
afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
})

function setup() {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)
  sqlite.exec(`
    INSERT INTO users (id,email,provider,provider_id) VALUES
      ('ana','ana@test.com','google','ana'),
      ('bia','bia@test.com','google','bia'),
      ('cia','cia@test.com','google','cia'),
      ('outsider','outsider@test.com','google','outsider');
    INSERT INTO competitions (id,name,slug,status) VALUES ('c','C','test-c','ongoing');
    INSERT INTO groups (id,name,competition_id,owner_user_id,invite_code,points_exact,points_winner)
      VALUES ('g1','Grupo','c','ana','ABCD-1234',3,1);
    INSERT INTO group_members (id,group_id,user_id,role,joined_at) VALUES
      ('m1','g1','ana','owner','2026-01-01T00:00:00Z'),
      ('m2','g1','bia','member','2026-01-02T00:00:00Z'),
      ('m3','g1','cia','member','2026-01-03T00:00:00Z');
    INSERT INTO teams (id,name,slug) VALUES ('h','H','h'), ('v','V','v');
    INSERT INTO matches
      (id,competition_id,external_id,provider,home_team_id,away_team_id,start_time,status,round,home_score,away_score,scored_at)
    VALUES
      ('m-fin','c','m-fin','test','h','v','2026-03-01T12:00:00Z','finished','5',2,1,'2026-03-01T14:00:00Z'),
      ('m-live','c','m-live','test','h','v','2026-03-01T15:00:00Z','live','5',1,0,NULL),
      ('m-open','c','m-open','test','h','v','2026-03-01T18:00:00Z','scheduled','5',NULL,NULL,NULL);
    INSERT INTO predictions
      (id,user_id,group_id,match_id,predicted_home_score,predicted_away_score,points_awarded,penalty_points,classified_points)
    VALUES
      ('p-ana-fin','ana','g1','m-fin',2,1,3,0,0),
      ('p-bia-fin','bia','g1','m-fin',0,0,0,0,0),
      ('p-cia-fin','cia','g1','m-fin',1,0,1,0,0),
      ('p-ana-live','ana','g1','m-live',1,0,0,0,0),
      ('p-bia-live','bia','g1','m-live',2,0,0,0,0),
      ('p-cia-live','cia','g1','m-live',0,1,0,0,0),
      ('p-ana-open','ana','g1','m-open',1,1,0,0,0);
  `)
  return { sqlite, db }
}

async function getLivePartial(db: D1Database, userId: string, groupId = 'g1') {
  const app = new Hono<AppContext>()
  app.route('/groups', groupsRouter)
  const token = await signJwt({ sub: userId, email: `${userId}@test.com` }, 'secret', 3600)
  return app.fetch(
    new Request(`https://test/groups/${groupId}/live-partial`, {
      headers: { Cookie: `session=${token}` },
    }),
    { DB: db, JWT_SECRET: 'secret' } as AppContext['Bindings'],
  )
}

describe('computeLivePartialStandings', () => {
  it('soma placares finais pontuados e ao vivo com a mesma função de pontos', () => {
    const livePoints = calculatePoints({
      actualHome: 1,
      actualAway: 0,
      predictedHome: 1,
      predictedAway: 0,
      pointsExact: 3,
      pointsWinner: 1,
    })
    expect(livePoints).toBe(3)

    const standings = computeLivePartialStandings(
      [
        { user_id: 'ana', joined_at: '2026-01-01T00:00:00Z' },
        { user_id: 'bia', joined_at: '2026-01-02T00:00:00Z' },
      ],
      [
        {
          id: 'fin',
          status: 'finished',
          home_score: 2,
          away_score: 1,
          scored_at: '2026-03-01T14:00:00Z',
        },
        { id: 'live', status: 'live', home_score: 1, away_score: 0, scored_at: null },
      ],
      [
        {
          user_id: 'ana',
          match_id: 'fin',
          predicted_home_score: 2,
          predicted_away_score: 1,
          multiplier: 1,
          live_multiplier: 1,
          points_awarded: 3,
          penalty_points: 0,
          classified_points: 0,
          points_exact: 3,
          points_winner: 1,
        },
        {
          user_id: 'ana',
          match_id: 'live',
          predicted_home_score: 1,
          predicted_away_score: 0,
          multiplier: 1,
          live_multiplier: 1,
          points_awarded: null,
          penalty_points: null,
          classified_points: null,
          points_exact: 3,
          points_winner: 1,
        },
        {
          user_id: 'bia',
          match_id: 'fin',
          predicted_home_score: 0,
          predicted_away_score: 0,
          multiplier: 1,
          live_multiplier: 1,
          points_awarded: 0,
          penalty_points: 0,
          classified_points: 0,
          points_exact: 3,
          points_winner: 1,
        },
        {
          user_id: 'bia',
          match_id: 'live',
          predicted_home_score: 2,
          predicted_away_score: 0,
          multiplier: 1,
          live_multiplier: 1,
          points_awarded: null,
          penalty_points: null,
          classified_points: null,
          points_exact: 3,
          points_winner: 1,
        },
      ],
    )

    expect(standings).toMatchObject([
      { user_id: 'ana', position: 1, round_points: 6, round_exact: 2 },
      { user_id: 'bia', position: 2, round_points: 1, round_exact: 0 },
    ])
  })

  const pick = (user_id: string, match_id: string, home: number, away: number, extra = {}) => ({
    user_id,
    match_id,
    predicted_home_score: home,
    predicted_away_score: away,
    multiplier: 1,
    live_multiplier: 1,
    points_awarded: null,
    penalty_points: null,
    classified_points: null,
    points_exact: 3,
    points_winner: 1,
    ...extra,
  })

  it('conta uma vez o jogo encerrado sem apuração e o bônus já apurado, mesmo sem linha no ranking', () => {
    const [ana, bia] = computeLivePartialStandings(
      [
        { user_id: 'ana', joined_at: '2026-01-01T00:00:00Z', total_points: 5, exact_hits: 1 },
        { user_id: 'bia', joined_at: '2026-01-02T00:00:00Z' },
      ],
      [
        { id: 'fin', status: 'finished', home_score: 1, away_score: 1, scored_at: '2026-03-01T14:00:00Z' },
        { id: 'sem-apurar', status: 'finished', home_score: 2, away_score: 0, scored_at: null },
      ],
      [
        pick('ana', 'fin', 1, 1, { points_awarded: 3, penalty_points: 1, classified_points: 1 }),
        pick('ana', 'sem-apurar', 2, 0, { points_awarded: 0 }),
        pick('bia', 'sem-apurar', 1, 0, { points_awarded: 0 }),
      ],
    )
    expect(ana).toMatchObject({ user_id: 'ana', season_points: 8, season_exact: 2, round_points: 8 })
    expect(bia).toMatchObject({ user_id: 'bia', season_points: 1, season_exact: 0 })
  })

  it('jogo cancelado com placar no banco não vira placar exato', () => {
    const [ana] = computeLivePartialStandings(
      [{ user_id: 'ana', joined_at: '2026-01-01T00:00:00Z' }],
      [{ id: 'x', status: 'cancelled', home_score: 0, away_score: 0, scored_at: null }],
      [pick('ana', 'x', 0, 0)],
    )
    expect(ana).toMatchObject({ round_exact: 0, season_exact: 0, season_points: 0 })
  })

  it('soma à temporada só o que o ranking ainda não contou, com dobro e jogo reaberto', () => {
    const standings = computeLivePartialStandings(
      [
        { user_id: 'ana', joined_at: '2026-01-01T00:00:00Z', total_points: 10, exact_hits: 2 },
        { user_id: 'bia', joined_at: '2026-01-02T00:00:00Z', total_points: 3, exact_hits: 1 },
        { user_id: 'cia', joined_at: '2026-01-03T00:00:00Z', total_points: 9, exact_hits: 1 },
      ],
      [
        { id: 'fin', status: 'finished', home_score: 2, away_score: 1, scored_at: '2026-03-01T14:00:00Z' },
        { id: 'reaberto', status: 'live', home_score: 0, away_score: 0, scored_at: null },
        { id: 'live', status: 'live', home_score: 1, away_score: 0, scored_at: null },
      ],
      [
        pick('ana', 'fin', 2, 1, { points_awarded: 3 }),
        pick('ana', 'live', 0, 2),
        pick('bia', 'live', 1, 0, { live_multiplier: 2 }),
        pick('cia', 'reaberto', 1, 0, { points_awarded: 3 }),
        pick('cia', 'live', 2, 0),
      ],
    )

    const season = [...standings]
      .sort((a, b) => a.season_position - b.season_position)
      .map((row) => [row.season_position, row.user_id, row.season_points, row.season_exact])
    expect(season).toEqual([
      [1, 'ana', 10, 2],
      [2, 'bia', 9, 2],
      [3, 'cia', 7, 0],
    ])
    expect(standings[0]).toMatchObject({ user_id: 'bia', position: 1, round_points: 6 })
  })
})

describe('refreshLiveRoundSnapshots', () => {
  it('grava snapshot idempotente para grupo com jogo ao vivo e atualiza no tick seguinte', async () => {
    const { sqlite, db } = setup()
    const first = await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z')
    expect(first).toEqual({ upserted: 1, deleted: 0, skipped: false })

    const row = sqlite
      .prepare('SELECT round, updated_at, payload FROM live_round_snapshots WHERE group_id = ?')
      .get('g1') as { round: string; updated_at: string; payload: string }
    expect(row.round).toBe('5')
    expect(row.updated_at).toBe('2026-03-01T15:30:00Z')
    const payload = JSON.parse(row.payload) as {
      standings: { user_id: string; round_points: number }[]
    }
    expect(payload.standings.map((s) => s.user_id)).toEqual(['ana', 'bia', 'cia'])
    expect(payload.standings[0].round_points).toBe(6)

    sqlite.exec(`UPDATE matches SET home_score = 2, away_score = 0 WHERE id = 'm-live'`)
    const second = await refreshLiveRoundSnapshots(db, '2026-03-01T15:35:00Z')
    expect(second).toEqual({ upserted: 1, deleted: 0, skipped: false })
    const updated = sqlite
      .prepare('SELECT updated_at, payload FROM live_round_snapshots WHERE group_id = ?')
      .get('g1') as { updated_at: string; payload: string }
    expect(updated.updated_at).toBe('2026-03-01T15:35:00Z')
    const next = JSON.parse(updated.payload) as {
      standings: { user_id: string; round_points: number }[]
    }
    expect(next.standings.find((s) => s.user_id === 'bia')?.round_points).toBe(3)
  })

  it('não grava sem jogo ao vivo, mantém a parcial até a rodada pontuar e apaga depois', async () => {
    const { sqlite, db } = setup()
    await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z')
    expect(
      sqlite.prepare('SELECT COUNT(*) AS n FROM live_round_snapshots').get(),
    ).toEqual({ n: 1 })

    sqlite.exec(`UPDATE matches SET status = 'scheduled', home_score = NULL, away_score = NULL WHERE id = 'm-live'`)
    const waiting = await refreshLiveRoundSnapshots(db, '2026-03-01T16:00:00Z')
    expect(waiting.upserted).toBe(0)
    expect(waiting.deleted).toBe(0)
    expect(
      sqlite.prepare('SELECT COUNT(*) AS n FROM live_round_snapshots').get(),
    ).toEqual({ n: 1 })

    sqlite.exec(`
      UPDATE matches SET status = 'finished', home_score = 1, away_score = 1, scored_at = '2026-03-01T20:00:00Z' WHERE id = 'm-live';
      UPDATE matches SET status = 'finished', home_score = 0, away_score = 0, scored_at = '2026-03-01T20:00:00Z' WHERE id = 'm-open';
    `)
    const closed = await refreshLiveRoundSnapshots(db, '2026-03-01T20:05:00Z')
    expect(closed.deleted).toBe(1)
    expect(
      sqlite.prepare('SELECT COUNT(*) AS n FROM live_round_snapshots').get(),
    ).toEqual({ n: 0 })
  })

  it('refaz a parcial com o placar final quando o último jogo ao vivo encerra e a rodada continua', async () => {
    const { sqlite, db } = setup()
    sqlite.exec(`INSERT INTO leaderboard (group_id,user_id,total_points,exact_hits) VALUES
      ('g1','ana',3,1), ('g1','bia',0,0), ('g1','cia',1,0)`)
    await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z')
    const before = await readLivePartial(db, 'g1', Date.parse('2026-03-01T15:30:00Z'))
    if (before.status !== 'live') throw new Error('sem parcial')
    expect(before.standings.find((s) => s.user_id === 'ana')?.season_points).toBe(6)

    sqlite.exec(`
      UPDATE matches SET status = 'finished', home_score = 1, away_score = 1, scored_at = '2026-03-01 16:55:00' WHERE id = 'm-live';
    `)
    const closed = await refreshLiveRoundSnapshots(db, '2026-03-01T17:00:00Z')
    expect(closed).toEqual({ upserted: 1, deleted: 0, skipped: false })

    const after = await readLivePartial(db, 'g1', Date.parse('2026-03-01T17:00:00Z'))
    expect((await readLivePartial(db, 'g1', Date.parse('2026-03-01T18:05:00Z'))).status).toBe('live')
    expect(await readLivePartial(db, 'g1', Date.parse('2026-03-01T18:15:00Z'))).toEqual({
      status: 'none',
      stale: true,
    })
    expect(await readLivePartial(db, 'g1', Date.parse('2026-03-01T17:30:00Z'))).toMatchObject({
      status: 'live',
      next_start: '2026-03-01T18:00:00Z',
    })
    if (after.status !== 'live') throw new Error('sem parcial')
    expect(after.updated_at).toBe('2026-03-01T17:00:00Z')
    expect(after.standings.map((s) => [s.user_id, s.round_points, s.season_points])).toEqual([
      ['ana', 3, 3],
      ['cia', 1, 1],
      ['bia', 0, 0],
    ])

    const idle = await refreshLiveRoundSnapshots(db, '2026-03-01T17:30:00Z')
    expect(idle).toEqual({ upserted: 0, deleted: 0, skipped: false })
  })

  it('refaz a parcial no mesmo tick que pontua, com scored_at posterior ao início do tick, e depois para', async () => {
    const { sqlite, db } = setup()
    await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00.000Z')
    sqlite.exec(`
      UPDATE matches SET status = 'finished', home_score = 1, away_score = 1, scored_at = '2026-03-01 17:00:04' WHERE id = 'm-live';
    `)
    expect((await refreshLiveRoundSnapshots(db, '2026-03-01T17:00:00.000Z')).upserted).toBe(1)
    await refreshLiveRoundSnapshots(db, '2026-03-01T17:30:00.000Z')
    expect((await refreshLiveRoundSnapshots(db, '2026-03-01T18:00:00.000Z')).upserted).toBe(0)
  })

  it.each([
    ['de grupo excluído', `UPDATE groups SET deleted_at = '2026-03-01T16:00:00Z' WHERE id = 'g2'`],
    ['de grupo que mudou de competição', `UPDATE groups SET competition_id = 'c2' WHERE id = 'g2'`],
    ['de grupo sem membros', `DELETE FROM group_members WHERE group_id = 'g2'`],
    [
      'atrasada em grupo ativo',
      `CREATE TRIGGER congela BEFORE UPDATE ON live_round_snapshots
       WHEN OLD.group_id = 'g2' BEGIN SELECT RAISE(IGNORE); END`,
    ],
  ])('para de regravar depois do placar final com parcial %s', async (_, change) => {
    const { sqlite, db } = setup()
    sqlite.exec(`
      INSERT INTO competitions (id,name,slug,status) VALUES ('c2','C2','test-c2','ongoing');
      INSERT INTO groups (id,name,competition_id,owner_user_id,invite_code)
        VALUES ('g2','Outro','c','ana','EFGH-1234');
      INSERT INTO group_members (id,group_id,user_id,role) VALUES ('m4','g2','ana','owner');
    `)
    expect((await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z')).upserted).toBe(2)
    sqlite.exec(change)
    sqlite.exec(`UPDATE matches SET status = 'finished', home_score = 1, away_score = 1,
      scored_at = '2026-03-01 16:55:00' WHERE id = 'm-live'`)

    expect((await refreshLiveRoundSnapshots(db, '2026-03-01T17:00:00Z')).upserted).toBeGreaterThan(0)
    expect((await refreshLiveRoundSnapshots(db, '2026-03-01T17:30:00Z')).upserted).toBe(0)
    expect((await refreshLiveRoundSnapshots(db, '2026-03-01T18:00:00Z')).upserted).toBe(0)
    expect(await readLivePartial(db, 'g1', Date.parse('2026-03-01T17:00:00Z'))).toMatchObject({
      updated_at: '2026-03-01T17:00:00Z',
    })
  })

  it('não refaz nada quando só um grupo excluído tem parcial', async () => {
    const { sqlite, db } = setup()
    await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z')
    sqlite.exec(`
      UPDATE groups SET deleted_at = '2026-03-01T16:00:00Z' WHERE id = 'g1';
      UPDATE matches SET status = 'finished', scored_at = '2026-03-01 16:55:00' WHERE id = 'm-live';
    `)
    expect((await refreshLiveRoundSnapshots(db, '2026-03-01T17:00:00Z')).upserted).toBe(0)
  })

  it('refaz só a rodada ao vivo quando a parcial guardada é de outra rodada da competição', async () => {
    const { sqlite, db } = setup()
    await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z')
    sqlite.exec(`
      UPDATE matches SET status = 'finished', scored_at = NULL WHERE id = 'm-live';
      INSERT INTO matches
        (id,competition_id,external_id,provider,home_team_id,away_team_id,start_time,status,round,home_score,away_score)
      VALUES ('m-next','c','m-next','test','h','v','2026-03-02T12:00:00Z','live','10',0,0);
    `)
    expect((await refreshLiveRoundSnapshots(db, '2026-03-02T12:30:00Z')).upserted).toBe(1)
    expect(await readLivePartial(db, 'g1', Date.parse('2026-03-02T12:30:00Z'))).toMatchObject({
      status: 'live',
      round: '10',
    })
  })

  it('atualiza vários grupos ao vivo num tick com chamadas independentes de grupos', async () => {
    const { sqlite, db } = setup()
    sqlite.exec(`
      INSERT INTO groups (id,name,competition_id,owner_user_id,invite_code,points_exact,points_winner)
        VALUES ('g2','Outro','c','bia','ABCD-5678',3,1), ('g3','Terceiro','c','cia','ABCD-9012',3,1);
      INSERT INTO group_members (id,group_id,user_id,role,joined_at) VALUES
        ('m4','g2','bia','owner','2026-01-02T00:00:00Z'),
        ('m5','g2','ana','member','2026-01-01T00:00:00Z'),
        ('m6','g3','cia','owner','2026-01-03T00:00:00Z'),
        ('m7','g3','bia','member','2026-01-02T00:00:00Z');
      INSERT INTO predictions (id,user_id,group_id,match_id,predicted_home_score,predicted_away_score,points_awarded)
        VALUES ('p-g2-bia','bia','g2','m-live',1,0,0), ('p-g3-cia','cia','g3','m-fin',2,1,3);
    `)

    const budget = { limit: 50, used: 0 }
    const counted = countD1Calls(db, budget)
    const outcome = await refreshLiveRoundSnapshots(counted, '2026-03-01T15:30:00Z', budget)
    expect(outcome).toEqual({ upserted: 3, deleted: 0, skipped: false })
    expect(budget.used).toBeLessThanOrEqual(7)
    expect(
      sqlite.prepare('SELECT COUNT(*) AS n FROM live_round_snapshots').get(),
    ).toEqual({ n: 3 })
  })

  it('pula o tick inteiro quando o orçamento não cobre as fases, sem partial starvation', async () => {
    const { sqlite, db } = setup()
    const outcome = await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z', {
      limit: 1,
      used: 1,
    })
    expect(outcome).toEqual({ upserted: 0, deleted: 0, skipped: true })
    expect(
      sqlite.prepare('SELECT COUNT(*) AS n FROM live_round_snapshots').get(),
    ).toEqual({ n: 0 })
  })

  it('com o saldo do dreno esgotado não faz chamada, e o tick seguinte grava', async () => {
    const { sqlite, db } = setup()
    const count = () =>
      sqlite.prepare('SELECT count(*) AS n FROM live_round_snapshots').get()!.n as number
    const spent = { limit: 45, used: 44 }
    const outcome = await refreshLiveRoundSnapshots(countD1Calls(db, spent), undefined, spent)
    expect(outcome.skipped).toBe(true)
    expect(spent.used).toBe(44)
    expect(count()).toBe(0)

    const next = { limit: 45, used: 10 }
    await refreshLiveRoundSnapshots(countD1Calls(db, next), undefined, next)
    expect(count()).toBe(1)
    expect(next.used).toBeLessThanOrEqual(next.limit)
  })

  it('dobro dobra a parcial do jogo ao vivo e do jogo já pontuado', async () => {
    const { sqlite, db } = setup()
    sqlite.exec(
      `INSERT INTO double_matches (group_id, user_id, round, match_id, updated_at)
       VALUES ('g1', 'ana', '5', 'm-live', '2026-03-01T15:00:00Z')`,
    )

    await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z')
    const row = sqlite
      .prepare('SELECT payload FROM live_round_snapshots WHERE group_id = ?')
      .get('g1') as { payload: string }
    const payload = JSON.parse(row.payload) as {
      standings: { user_id: string; round_points: number }[]
    }
    expect(payload.standings[0]).toMatchObject({ user_id: 'ana', round_points: 9, round_exact: 2 })

    sqlite.exec(`
      UPDATE predictions SET multiplier = 2, points_awarded = 3 WHERE id = 'p-ana-live';
      UPDATE matches SET status = 'finished', home_score = 1, away_score = 0,
        scored_at = '2026-03-01T17:00:00Z' WHERE id = 'm-live';
    `)
    await refreshLiveRoundSnapshots(db, '2026-03-01T17:05:00Z')
    const scoredRow = sqlite
      .prepare('SELECT payload FROM live_round_snapshots WHERE group_id = ?')
      .get('g1') as { payload: string }
    const scored = JSON.parse(scoredRow.payload) as {
      standings: { user_id: string; round_points: number }[]
    }
    expect(scored.standings[0]).toMatchObject({ user_id: 'ana', round_points: 9 })
  })

  it('dobro desligado no grupo não dobra a parcial, mesmo com escolha na tabela', async () => {
    const { sqlite, db } = setup()
    sqlite.exec(`
      INSERT INTO double_matches (group_id, user_id, round, match_id, updated_at)
        VALUES ('g1', 'ana', '5', 'm-live', '2026-03-01T15:00:00Z');
      UPDATE groups SET double_match_enabled = 0 WHERE id = 'g1';
    `)

    await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z')
    const row = sqlite
      .prepare('SELECT payload FROM live_round_snapshots WHERE group_id = ?')
      .get('g1') as { payload: string }
    const payload = JSON.parse(row.payload) as {
      standings: { user_id: string; round_points: number }[]
    }
    expect(payload.standings[0]).toMatchObject({ user_id: 'ana', round_points: 6 })
  })
})

describe('GET /groups/:id/live-partial', () => {
  it('serve o snapshot com timestamp e none sem snapshot, sem recalcular', async () => {
    const { db } = setup()
    const spy = vi.spyOn(db, 'batch')

    const empty = await getLivePartial(db, 'ana')
    expect(empty.status).toBe(200)
    expect(await empty.json()).toEqual({ status: 'none' })
    expect(spy).not.toHaveBeenCalled()

    const timestamp = new Date().toISOString()
    await refreshLiveRoundSnapshots(db, timestamp)
    spy.mockClear()

    const live = await getLivePartial(db, 'ana')
    expect(live.status).toBe(200)
    const body = (await live.json()) as {
      status: string
      round: string
      updated_at: string
      standings: { user_id: string; position: number; round_points: number }[]
    }
    expect(body.status).toBe('live')
    expect(body.round).toBe('5')
    expect(body.updated_at).toBe(timestamp)
    expect(body.standings[0]).toMatchObject({ user_id: 'ana', position: 1, round_points: 6 })
    expect(spy).not.toHaveBeenCalled()

    const outsider = await getLivePartial(db, 'outsider')
    expect(outsider.status).toBe(404)
  })

  it('readLivePartial devolve none para payload inválido', async () => {
    const { sqlite, db } = setup()
    sqlite.exec(`
      INSERT INTO live_round_snapshots (group_id, competition_id, round, updated_at, payload)
      VALUES ('g1', 'c', '5', '2026-03-01T15:30:00Z', 'not-json')
    `)
    expect(await readLivePartial(db, 'g1', Date.parse('2026-03-01T15:30:00Z'))).toEqual({
      status: 'none',
    })
  })

  it('lê o ranking do grupo e devolve a posição na temporada', async () => {
    const { sqlite, db } = setup()
    sqlite.exec(`INSERT INTO leaderboard (group_id,user_id,total_points,exact_hits) VALUES
      ('g1','ana',3,1), ('g1','bia',20,4), ('g1','cia',1,0)`)
    await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00.000Z')
    const partial = await readLivePartial(db, 'g1', Date.parse('2026-03-01T15:30:00Z'))
    if (partial.status !== 'live') throw new Error('sem parcial')
    const bia = partial.standings.find((row) => row.user_id === 'bia')
    expect(partial.standings[0].user_id).toBe('ana')
    expect(bia).toMatchObject({ season_position: 1, season_points: 21, season_exact: 4 })
  })
})

it('expira a parcial anterior mesmo quando o cron pula a atualização', async () => {
  const { db } = setup()
  await refreshLiveRoundSnapshots(db, new Date(Date.now() - 16 * 60_000).toISOString())
  expect(
    (await refreshLiveRoundSnapshots(db, new Date().toISOString(), { limit: 1, used: 1 })).skipped,
  ).toBe(true)
  expect(await readLivePartial(db, 'g1')).toEqual({ status: 'none', stale: true })
})

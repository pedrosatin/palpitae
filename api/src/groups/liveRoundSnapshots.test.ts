import { Hono } from 'hono'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signJwt } from '../auth/jwt'
import { calculatePoints } from '../matches/scoring'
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
          points_awarded: null,
          penalty_points: null,
          classified_points: null,
          points_exact: 3,
          points_winner: 1,
        },
      ],
    )

    expect(standings).toEqual([
      { user_id: 'ana', position: 1, round_points: 6, round_exact: 2 },
      { user_id: 'bia', position: 2, round_points: 1, round_exact: 0 },
    ])
  })
})

describe('refreshLiveRoundSnapshots', () => {
  it('grava snapshot idempotente para grupo com jogo ao vivo e atualiza no tick seguinte', async () => {
    const { sqlite, db } = setup()
    const first = await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z')
    expect(first).toEqual({ upserted: 1, deleted: 0 })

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
    expect(second).toEqual({ upserted: 1, deleted: 0 })
    const updated = sqlite
      .prepare('SELECT updated_at, payload FROM live_round_snapshots WHERE group_id = ?')
      .get('g1') as { updated_at: string; payload: string }
    expect(updated.updated_at).toBe('2026-03-01T15:35:00Z')
    const next = JSON.parse(updated.payload) as {
      standings: { user_id: string; round_points: number }[]
    }
    expect(next.standings.find((s) => s.user_id === 'bia')?.round_points).toBe(3)
  })

  it('não grava sem jogo ao vivo e invalida snapshot quando a rodada fecha', async () => {
    const { sqlite, db } = setup()
    await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z')
    expect(
      sqlite.prepare('SELECT COUNT(*) AS n FROM live_round_snapshots').get(),
    ).toEqual({ n: 1 })

    sqlite.exec(`UPDATE matches SET status = 'scheduled', home_score = NULL, away_score = NULL WHERE id = 'm-live'`)
    const cleared = await refreshLiveRoundSnapshots(db, '2026-03-01T16:00:00Z')
    expect(cleared.upserted).toBe(0)
    expect(cleared.deleted).toBe(1)
    expect(
      sqlite.prepare('SELECT COUNT(*) AS n FROM live_round_snapshots').get(),
    ).toEqual({ n: 0 })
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

    await refreshLiveRoundSnapshots(db, '2026-03-01T15:30:00Z')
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
    expect(body.updated_at).toBe('2026-03-01T15:30:00Z')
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
    expect(await readLivePartial(db, 'g1')).toEqual({ status: 'none' })
  })
})

import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { signJwt } from '../auth/jwt'
import { lockedSql } from '../matches/locking'
import { createSqliteD1 } from '../testing/sqliteD1'
import type { AppContext } from '../types'
import {
  buildGroupLeg1PredictionsSql,
  buildGroupPredictionsRoundSql,
} from './groupPicks'
import { OPEN_PICKERS_ROUND_SQL } from './openPickers'
import { predictionsRouter } from './router'

const JWT_SECRET = 'test-secret-group-round'

async function fetchGroupPicks(
  db: D1Database,
  userId: string,
  query: string,
): Promise<Response> {
  const token = await signJwt({ sub: userId, email: `${userId}@example.test` }, JWT_SECRET, 3600)
  const app = new Hono<AppContext>()
  app.route('/predictions', predictionsRouter)
  return app.fetch(
    new Request(`http://localhost/predictions/group${query}`, {
      headers: { Cookie: `session=${token}` },
    }),
    {
      DB: db,
      JWT_SECRET,
      GOOGLE_CLIENT_ID: 'cid',
      GOOGLE_CLIENT_SECRET: 'csec',
      BASE_URL: 'http://localhost:8787',
      FRONTEND_URL: 'http://localhost:5173',
      FOOTBALL_API_KEY: 'test-key',
      RESEND_API_KEY: 'test-key',
    } as AppContext['Bindings'],
  )
}

function seedLeagueFixture(visibility: 'public' | 'hidden') {
  const { sqlite, db } = createSqliteD1()
  sqlite.exec(`
    INSERT INTO competitions(id, name, slug, status, type)
    VALUES ('comp-1', 'Liga Teste', 'liga-teste', 'ongoing', 'league');
    INSERT INTO teams(id, name, slug)
    VALUES ('t1', 'Time A', 'time-a'), ('t2', 'Time B', 'time-b');
    INSERT INTO users(id, email, provider, provider_id, user_name) VALUES
      ('u1', 'u1@example.test', 'google', 'u1', 'Ana'),
      ('u2', 'u2@example.test', 'google', 'u2', 'Bruno'),
      ('u3', 'u3@example.test', 'google', 'u3', 'Carlos'),
      ('u4', 'u4@example.test', 'google', 'u4', 'Daniela'),
      ('u5', 'u5@example.test', 'google', 'u5', 'Fora');
    INSERT INTO groups(id, name, competition_id, owner_user_id, invite_code, points_exact, points_winner, predictions_visibility)
    VALUES ('g1', 'Bolão', 'comp-1', 'u1', 'inv-1', 3, 1, '${visibility}');
    INSERT INTO group_members(id, group_id, user_id) VALUES
      ('gm1', 'g1', 'u1'),
      ('gm2', 'g1', 'u2'),
      ('gm3', 'g1', 'u3');
    INSERT INTO group_bans(group_id, user_id) VALUES ('g1', 'u3');

    INSERT INTO matches(id, competition_id, external_id, provider, home_team_id, away_team_id, start_time, status, round, phase, home_score, away_score) VALUES
      ('m-r1', 'comp-1', 'ext-1', 'test', 't1', 't2', '2024-05-01T18:00:00Z', 'finished', '1', 'REGULAR_SEASON', 2, 1),
      ('m-r2', 'comp-1', 'ext-2', 'test', 't1', 't2', '2099-05-08T18:00:00Z', 'scheduled', '2', 'REGULAR_SEASON', NULL, NULL),
      ('m-r3', 'comp-1', 'ext-3', 'test', 't1', 't2', '2099-05-15T18:00:00Z', 'scheduled', '3', 'REGULAR_SEASON', NULL, NULL);

    INSERT INTO predictions(id, user_id, group_id, match_id, predicted_home_score, predicted_away_score, points_awarded) VALUES
      ('p1', 'u1', 'g1', 'm-r1', 2, 1, 3),
      ('p2', 'u2', 'g1', 'm-r1', 1, 0, 1),
      ('p3', 'u3', 'g1', 'm-r1', 2, 1, 3),
      ('p4', 'u4', 'g1', 'm-r1', 0, 0, 0),
      ('p5', 'u1', 'g1', 'm-r2', 1, 1, 0),
      ('p6', 'u2', 'g1', 'm-r2', 3, 0, 0),
      ('p7', 'u3', 'g1', 'm-r2', 2, 2, 0),
      ('p8', 'u4', 'g1', 'm-r2', 4, 0, 0),
      ('p9', 'u1', 'g1', 'm-r3', 0, 1, 0),
      ('p10', 'u2', 'g1', 'm-r3', 2, 0, 0);
  `)
  return { sqlite, db }
}

describe('GET /predictions/group com recorte opcional por rodada', () => {
  it.each(['public', 'hidden'] as const)(
    'mantém paridade exata entre recorte por rodada, round=default e legado sem filtro (%s)',
    async (visibility) => {
      const { sqlite, db } = seedLeagueFixture(visibility)
      try {
        const legacyRes = await fetchGroupPicks(db, 'u1', '?group_id=g1')
        expect(legacyRes.status).toBe(200)
        const legacy = (await legacyRes.json()) as {
          round?: string | null
          self_user_id: string
          members: Array<{ user_id: string; display: string }>
          predictions: Array<{ match_id: string; user_id: string }>
          open_pickers: Record<string, string[]>
        }
        expect('round' in legacy).toBe(false)
        expect(legacy.members.map((m) => m.user_id)).toEqual(['u1', 'u2'])

        const defaultRes = await fetchGroupPicks(db, 'u1', '?group_id=g1&round=default')
        expect(defaultRes.status).toBe(200)
        const def = (await defaultRes.json()) as typeof legacy
        expect(def.round).toBe('2')
        expect(def.members).toEqual(legacy.members)
        expect(def.predictions).toEqual(legacy.predictions.filter((p) => p.match_id === 'm-r2'))
        expect(def.open_pickers).toEqual({ 'm-r2': legacy.open_pickers['m-r2'] })

        const round1Res = await fetchGroupPicks(db, 'u1', '?group_id=g1&round=1')
        expect(round1Res.status).toBe(200)
        const round1 = (await round1Res.json()) as typeof legacy
        expect(round1.round).toBe('1')
        expect(round1.predictions).toEqual(legacy.predictions.filter((p) => p.match_id === 'm-r1'))
        expect(round1.open_pickers).toEqual({})

        expect(def.predictions.map((p) => p.user_id)).toEqual(
          visibility === 'hidden' ? ['u1'] : ['u1', 'u2'],
        )
        expect([...(def.open_pickers['m-r2'] ?? [])].sort((a, b) => a.localeCompare(b))).toEqual([
          'u1',
          'u2',
        ])

        for (const payload of [def, round1]) {
          expect(payload.predictions.some((p) => p.user_id === 'u3' || p.user_id === 'u4')).toBe(
            false,
          )
          for (const pickers of Object.values(payload.open_pickers)) {
            expect(pickers).not.toContain('u3')
            expect(pickers).not.toContain('u4')
          }
        }
      } finally {
        sqlite.close()
      }
    },
  )

  it('bloqueia não-membro e devolve vazio quando competição não tem jogos em round=default', async () => {
    const { sqlite, db } = seedLeagueFixture('hidden')
    try {
      const denied = await fetchGroupPicks(db, 'u5', '?group_id=g1&round=default')
      expect(denied.status).toBe(403)

      sqlite.exec(`DELETE FROM matches WHERE competition_id = 'comp-1'`)
      const emptyRes = await fetchGroupPicks(db, 'u1', '?group_id=g1&round=default')
      expect(emptyRes.status).toBe(200)
      const body = (await emptyRes.json()) as {
        round: string | null
        predictions: unknown[]
        open_pickers: Record<string, string[]>
      }
      expect(body.round).toBeNull()
      expect(body.predictions).toEqual([])
      expect(body.open_pickers).toEqual({})
    } finally {
      sqlite.close()
    }
  })

  it('calcula predicted_classified na volta mesmo com a ida em outra rodada e respeita anti-cópia', async () => {
    const { sqlite, db } = createSqliteD1()
    try {
      sqlite.exec(`
        INSERT INTO competitions(id, name, slug, status, type, penalty_phases)
        VALUES ('cup', 'Copa', 'copa', 'ongoing', 'cup', '["QUARTER_FINALS"]');
        INSERT INTO teams(id, name, slug) VALUES ('a', 'Time A', 'a'), ('b', 'Time B', 'b');
        INSERT INTO users(id, email, provider, provider_id, user_name) VALUES
          ('u1', 'u1@example.test', 'google', 'u1', 'Ana'),
          ('u2', 'u2@example.test', 'google', 'u2', 'Bruno');
        INSERT INTO groups(id, name, competition_id, owner_user_id, invite_code, points_exact, points_winner, predictions_visibility)
        VALUES ('g-cup', 'Bolão Copa', 'cup', 'u1', 'inv-cup', 3, 1, 'hidden');
        INSERT INTO group_members(id, group_id, user_id) VALUES
          ('gm1', 'g-cup', 'u1'),
          ('gm2', 'g-cup', 'u2');

        INSERT INTO matches(id, competition_id, external_id, provider, home_team_id, away_team_id, start_time, status, round, phase, leg, home_score, away_score) VALUES
          ('leg1', 'cup', 'e-l1', 'test', 'a', 'b', '2024-06-01T18:00:00Z', 'finished', 'QF_IDA', 'QUARTER_FINALS', 1, 2, 0),
          ('leg2', 'cup', 'e-l2', 'test', 'b', 'a', '2024-06-08T18:00:00Z', 'finished', 'QF_VOLTA', 'QUARTER_FINALS', 2, 1, 0);

        INSERT INTO predictions(id, user_id, group_id, match_id, predicted_home_score, predicted_away_score) VALUES
          ('p-u1-1', 'u1', 'g-cup', 'leg1', 2, 0),
          ('p-u1-2', 'u1', 'g-cup', 'leg2', 1, 0),
          ('p-u2-1', 'u2', 'g-cup', 'leg1', 0, 2),
          ('p-u2-2', 'u2', 'g-cup', 'leg2', 1, 0);
      `)

      const legacyRes = await fetchGroupPicks(db, 'u1', '?group_id=g-cup')
      const leg2Res = await fetchGroupPicks(db, 'u1', '?group_id=g-cup&round=QF_VOLTA')
      expect(legacyRes.status).toBe(200)
      expect(leg2Res.status).toBe(200)
      const legacy = (await legacyRes.json()) as {
        predictions: Array<{ match_id: string; user_id: string; predicted_classified: string | null }>
      }
      const leg2 = (await leg2Res.json()) as typeof legacy
      expect(leg2.predictions).toEqual(legacy.predictions.filter((p) => p.match_id === 'leg2'))
      expect(leg2.predictions.find((p) => p.user_id === 'u1')?.predicted_classified).toBe('away')
      expect(leg2.predictions.find((p) => p.user_id === 'u2')?.predicted_classified).toBe('home')

      sqlite.exec(
        `UPDATE matches SET status = 'scheduled', postponed = 1, home_score = NULL, away_score = NULL, start_time = '2099-06-01T18:00:00Z' WHERE id = 'leg1'`,
      )
      const guardedRes = await fetchGroupPicks(db, 'u1', '?group_id=g-cup&round=QF_VOLTA')
      const guarded = (await guardedRes.json()) as typeof legacy
      expect(guarded.predictions.find((p) => p.user_id === 'u1')?.predicted_classified).toBe('away')
      expect(guarded.predictions.find((p) => p.user_id === 'u2')?.predicted_classified).toBeNull()
    } finally {
      sqlite.close()
    }
  })

  it('usa índices existentes de jogo, membros e chave única no SQL real sem ANALYZE', () => {
    const { sqlite } = seedLeagueFixture('public')
    try {
      const now = '2026-12-29T18:00:00Z'
      const tieCols =
        'm.competition_id AS tie_competition_id, m.start_time AS tie_start_time, m.phase AS tie_phase, m.leg AS tie_leg, m.home_team_id AS tie_home_team_id, m.away_team_id AS tie_away_team_id'

      const publicPlan = (
        sqlite
          .prepare(`EXPLAIN QUERY PLAN ${buildGroupPredictionsRoundSql(true, tieCols)}`)
          .all(now, 'g1', 'comp-1', '2') as Array<{ detail: string }>
      )
        .map((r) => r.detail)
        .join('\n')
      expect(publicPlan).toContain('idx_matches_comp_round_start')
      expect(publicPlan).toContain('sqlite_autoindex_group_members_2')
      expect(publicPlan).toContain('sqlite_autoindex_predictions_2')

      const hiddenPlan = (
        sqlite
          .prepare(`EXPLAIN QUERY PLAN ${buildGroupPredictionsRoundSql(false, tieCols)}`)
          .all(now, 'g1', 'comp-1', '2', now, 'u1') as Array<{ detail: string }>
      )
        .map((r) => r.detail)
        .join('\n')
      expect(hiddenPlan).toContain('idx_matches_comp_round_start')
      expect(hiddenPlan).toContain('sqlite_autoindex_group_members_2')
      expect(hiddenPlan).toContain('sqlite_autoindex_predictions_2')

      const pickersPlan = (
        sqlite
          .prepare(`EXPLAIN QUERY PLAN ${OPEN_PICKERS_ROUND_SQL}`)
          .all('g1', 'comp-1', '2', now) as Array<{ detail: string }>
      )
        .map((r) => r.detail)
        .join('\n')
      expect(pickersPlan).toContain('idx_matches_comp_round_start')
      expect(pickersPlan).toContain('sqlite_autoindex_group_members_2')
      expect(pickersPlan).toContain('COVERING INDEX sqlite_autoindex_predictions_2')
      expect(OPEN_PICKERS_ROUND_SQL).not.toMatch(/score|points|penalty|classified/i)
      expect(OPEN_PICKERS_ROUND_SQL).toContain(lockedSql())

      const leg1Plan = (
        sqlite
          .prepare(`EXPLAIN QUERY PLAN ${buildGroupLeg1PredictionsSql(false)}`)
          .all(JSON.stringify(['m-r1']), 'g1', now, 'u1') as Array<{ detail: string }>
      )
        .map((r) => r.detail)
        .join('\n')
      expect(leg1Plan).toContain('sqlite_autoindex_group_members_2')
      expect(leg1Plan).toContain('sqlite_autoindex_predictions_2')
    } finally {
      sqlite.close()
    }
  })
})

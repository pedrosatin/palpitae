import { Hono } from 'hono'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signJwt } from '../auth/jwt'
import { scoreUnprocessedMatches } from '../matches/scoring'
import { createSqliteD1 } from '../testing/sqliteD1'
import type { AppContext } from '../types'
import {
  DOUBLE_MATCH_CURRENT_LOCKED_MSG,
  DOUBLE_MATCH_DISABLED_MSG,
  DOUBLE_MATCH_LOCKED_MSG,
  DOUBLE_MATCH_NOT_FOUND_MSG,
  DOUBLE_MATCH_REQUIRED_MSG,
} from './doubleMatch'
import { predictionsRouter } from './router'

const handles: ReturnType<typeof createSqliteD1>['sqlite'][] = []
afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
})

type DoubleList = { double_matches: { round: string; match_id: string; locked: boolean }[] }

function setup() {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)
  sqlite.exec(`
    INSERT INTO users (id,email,provider,provider_id) VALUES
      ('a','a@test.com','google','a'), ('b','b@test.com','google','b'),
      ('x','x@test.com','google','x'), ('p','pilot@test.com','google','p');
    INSERT INTO competitions (id,name,slug,status,penalty_phases,visibility) VALUES
      ('c','C','test-c','ongoing','["FINAL"]','public'),
      ('o','O','test-o','ongoing','[]','public'),
      ('pc','PC','test-pc','ongoing','[]','pilot');
    INSERT INTO teams (id,name,slug) VALUES ('h','H','h'), ('v','V','v');
    INSERT INTO matches (id,competition_id,external_id,provider,home_team_id,away_team_id,start_time,status,round,phase) VALUES
      ('m1','c','e1','test','h','v','2099-01-01T00:00:00Z','scheduled','1','REGULAR_SEASON'),
      ('m2','c','e2','test','v','h','2099-01-02T00:00:00Z','scheduled','1','REGULAR_SEASON'),
      ('m3','c','e3','test','h','v','2099-01-08T00:00:00Z','scheduled','2','REGULAR_SEASON'),
      ('fin','c','e4','test','h','v','2099-02-01T00:00:00Z','scheduled','FINAL','FINAL'),
      ('other','o','e5','test','h','v','2099-01-01T00:00:00Z','scheduled','1','REGULAR_SEASON'),
      ('pm1','pc','e7','test','h','v','2099-01-01T00:00:00Z','scheduled','1','REGULAR_SEASON');
    INSERT INTO groups (id,name,competition_id,owner_user_id,invite_code,points_exact,points_winner,points_penalty,points_classified)
      VALUES ('g','Grupo','c','a','g',3,1,2,4), ('pg','Piloto','pc','a','pg',3,1,2,4);
    INSERT INTO group_members (id,group_id,user_id) VALUES
      ('1','g','a'), ('2','g','b'), ('3','pg','a'), ('4','pg','p');
  `)
  const writeDataPoint = vi.fn()
  const app = new Hono<AppContext>()
  app.route('/predictions', predictionsRouter)
  async function request(userId: string, method: string, path: string, body?: unknown) {
    const token = await signJwt({ sub: userId, email: `${userId}@test.com` }, 'secret', 3600)
    return app.fetch(
      new Request(`https://test/predictions${path}`, {
        method,
        headers: { Cookie: `session=${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      {
        DB: db,
        JWT_SECRET: 'secret',
        PILOT_EMAILS: 'pilot@test.com',
        AE: { writeDataPoint },
      } as unknown as AppContext['Bindings'],
    )
  }
  const choose = (matchId: string, userId = 'a') =>
    request(userId, 'PUT', '/double', { group_id: 'g', match_id: matchId })
  const list = async (userId = 'a') => {
    const res = await request(userId, 'GET', '/double?group_id=g')
    expect(res.status).toBe(200)
    return ((await res.json()) as DoubleList).double_matches
  }
  return { sqlite, db, request, choose, list, writeDataPoint }
}

describe('jogo em dobro: escolha e troca', () => {
  it('escolhe um jogo da rodada e lista a escolha', async () => {
    const { choose, list } = setup()
    const res = await choose('m1')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, round: '1', match_id: 'm1' })
    expect(await list()).toEqual([{ round: '1', match_id: 'm1', locked: false }])
  })

  it('repetir a mesma escolha confirma sem regravar nem contar como troca', async () => {
    const { choose, sqlite, writeDataPoint } = setup()
    await choose('m1')
    const updatedAt = () =>
      (sqlite.prepare('SELECT updated_at FROM double_matches').get() as { updated_at: string })
        .updated_at
    const before = updatedAt()

    const again = await choose('m1')
    expect(again.status).toBe(200)
    expect(await again.json()).toEqual({ ok: true, round: '1', match_id: 'm1' })
    expect(updatedAt()).toBe(before)

    await choose('m2')
    const chosen = writeDataPoint.mock.calls
      .map(([point]) => point as { indexes: string[]; blobs: string[]; doubles: number[] })
      .filter((point) => point.indexes[0] === 'double_match_chosen')
    expect(chosen.map((point) => point.blobs[4])).toEqual(['choose', 'swap'])
    expect(chosen.map((point) => point.doubles)).toEqual([[1], [1]])
  })

  it('troca o jogo da rodada sem acumular duas escolhas', async () => {
    const { choose, list, sqlite } = setup()
    await choose('m1')
    expect((await choose('m2')).status).toBe(200)
    expect(await list()).toEqual([{ round: '1', match_id: 'm2', locked: false }])
    const rows = sqlite.prepare('SELECT COUNT(*) AS n FROM double_matches').get() as { n: number }
    expect(rows.n).toBe(1)
  })

  it('guarda uma escolha por rodada e por membro', async () => {
    const { choose, list } = setup()
    await choose('m1')
    await choose('m3')
    await choose('m2', 'b')
    expect(await list()).toEqual([
      { round: '1', match_id: 'm1', locked: false },
      { round: '2', match_id: 'm3', locked: false },
    ])
    expect(await list('b')).toEqual([{ round: '1', match_id: 'm2', locked: false }])
  })

  it('escolha sem palpite feito é aceita', async () => {
    const { choose, sqlite } = setup()
    expect((await choose('m3')).status).toBe(200)
    const rows = sqlite.prepare('SELECT COUNT(*) AS n FROM predictions').get() as { n: number }
    expect(rows.n).toBe(0)
  })

  it('remove a escolha enquanto o jogo não começou', async () => {
    const { request, choose, list } = setup()
    await choose('m1')
    const res = await request('a', 'DELETE', '/double?group_id=g&match_id=m1')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(await list()).toEqual([])
  })

  it('remoção sem escolha confirma sem erro', async () => {
    const { request } = setup()
    const res = await request('a', 'DELETE', '/double?group_id=g&match_id=m1')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })
})

describe('jogo em dobro: trava no início do jogo', () => {
  it('não escolhe jogo que já começou', async () => {
    const { choose, sqlite } = setup()
    sqlite.exec(`UPDATE matches SET status = 'live' WHERE id = 'm1'`)
    const res = await choose('m1')
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: DOUBLE_MATCH_LOCKED_MSG })
  })

  it('não troca quando o jogo escolhido já começou, e a lista mostra a trava', async () => {
    const { choose, list, sqlite } = setup()
    await choose('m1')
    sqlite.exec(`UPDATE matches SET start_time = '2020-01-01T00:00:00Z' WHERE id = 'm1'`)
    const res = await choose('m2')
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: DOUBLE_MATCH_CURRENT_LOCKED_MSG })
    expect(await list()).toEqual([{ round: '1', match_id: 'm1', locked: true }])
  })

  it('não remove a escolha de jogo que já começou', async () => {
    const { request, choose, list, sqlite } = setup()
    await choose('m1')
    sqlite.exec(`UPDATE matches SET locked_at = '2020-01-01T00:00:00Z' WHERE id = 'm1'`)
    const res = await request('a', 'DELETE', '/double?group_id=g&match_id=m1')
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: DOUBLE_MATCH_LOCKED_MSG })
    expect(await list()).toEqual([{ round: '1', match_id: 'm1', locked: true }])
  })

  it('remoção que perde a corrida de travamento recusa com 422 de travado', async () => {
    const { request, choose, list, sqlite } = setup()
    await choose('m1')
    sqlite.exec(`CREATE TRIGGER block_delete BEFORE DELETE ON double_matches
      BEGIN SELECT RAISE(IGNORE); END`)
    const res = await request('a', 'DELETE', '/double?group_id=g&match_id=m1')
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: DOUBLE_MATCH_LOCKED_MSG })
    expect(await list()).toEqual([{ round: '1', match_id: 'm1', locked: false }])
  })

  it('jogo adiado segue aberto para escolha e troca', async () => {
    const { choose, list, sqlite } = setup()
    await choose('m1')
    sqlite.exec(
      `UPDATE matches SET start_time = '2020-01-01T00:00:00Z', postponed = 1 WHERE id = 'm1'`,
    )
    expect(await list()).toEqual([{ round: '1', match_id: 'm1', locked: false }])
    expect((await choose('m2')).status).toBe(200)
    expect((await choose('m1')).status).toBe(200)
  })
})

describe('jogo em dobro: validações', () => {
  it('quem não é membro recebe 403', async () => {
    const { choose, request } = setup()
    expect((await choose('m1', 'x')).status).toBe(403)
    expect((await request('x', 'GET', '/double?group_id=g')).status).toBe(403)
  })

  it('quem não é membro não remove a escolha: 403 com erro claro', async () => {
    const { request, choose } = setup()
    await choose('m1')
    const res = await request('x', 'DELETE', '/double?group_id=g&match_id=m1')
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Acesso negado' })
  })

  it('jogo de outra competição responde 404 com erro claro', async () => {
    const { choose } = setup()
    const res = await choose('other')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: DOUBLE_MATCH_NOT_FOUND_MSG })
  })

  it('corpo sem match_id responde 400', async () => {
    const { request } = setup()
    const res = await request('a', 'PUT', '/double', { group_id: 'g' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: DOUBLE_MATCH_REQUIRED_MSG })
  })

  it('listagem sem group_id responde 400', async () => {
    const { request } = setup()
    const res = await request('a', 'GET', '/double')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'group_id é obrigatório' })
  })

  it('remoção sem match_id responde 400', async () => {
    const { request } = setup()
    const res = await request('a', 'DELETE', '/double?group_id=g')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: DOUBLE_MATCH_REQUIRED_MSG })
  })

  it('remoção de jogo de outra competição responde 404', async () => {
    const { request } = setup()
    const res = await request('a', 'DELETE', '/double?group_id=g&match_id=other')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: DOUBLE_MATCH_NOT_FOUND_MSG })
  })

  it('jogo removido leva a escolha junto, sem erro na leitura', async () => {
    const { choose, list, sqlite } = setup()
    await choose('m1')
    sqlite.exec(`DELETE FROM matches WHERE id = 'm1'`)
    expect(await list()).toEqual([])
    expect((await choose('m2')).status).toBe(200)
  })
})

describe('jogo em dobro: competição piloto', () => {
  it('grupo de competição piloto só aparece para quem tem acesso de piloto', async () => {
    const { request } = setup()
    const put = await request('a', 'PUT', '/double', { group_id: 'pg', match_id: 'pm1' })
    expect(put.status).toBe(404)
    expect(await put.json()).toEqual({ error: 'Grupo não encontrado' })
    expect((await request('a', 'GET', '/double?group_id=pg')).status).toBe(404)
    expect((await request('a', 'DELETE', '/double?group_id=pg&match_id=pm1')).status).toBe(404)

    const pilotPut = await request('p', 'PUT', '/double', { group_id: 'pg', match_id: 'pm1' })
    expect(pilotPut.status).toBe(200)
    expect(await pilotPut.json()).toEqual({ ok: true, round: '1', match_id: 'pm1' })
  })
})

type Sqlite = ReturnType<typeof setup>['sqlite']

function points(sqlite: Sqlite, userId: string, matchId: string) {
  return sqlite
    .prepare(
      `SELECT points_awarded, penalty_points, classified_points, multiplier
       FROM predictions WHERE user_id = ? AND match_id = ?`,
    )
    .get(userId, matchId)
}

function leaderboard(sqlite: Sqlite) {
  return sqlite
    .prepare('SELECT user_id, total_points, exact_hits FROM leaderboard ORDER BY user_id')
    .all()
}

function predict(sqlite: Sqlite, rows: string) {
  sqlite.exec(`INSERT INTO predictions
    (id,user_id,group_id,match_id,predicted_home_score,predicted_away_score,predicted_penalty_winner)
    VALUES ${rows}`)
}

describe('jogo em dobro: pontuação', () => {
  it('dobra o placar exato e o vencedor só do jogo escolhido', async () => {
    const { db, sqlite, choose } = setup()
    predict(
      sqlite,
      `('p1','a','g','m1',2,1,NULL), ('p2','a','g','m2',1,0,NULL),
       ('p3','b','g','m1',2,1,NULL), ('p4','b','g','m2',1,0,NULL)`,
    )
    await choose('m1')
    await choose('m2', 'b')
    sqlite.exec(`UPDATE matches SET status = 'finished', home_score = 2, away_score = 1 WHERE id = 'm1';
      UPDATE matches SET status = 'finished', home_score = 3, away_score = 0 WHERE id = 'm2'`)

    await scoreUnprocessedMatches('c', db)

    expect(points(sqlite, 'a', 'm1')).toEqual({
      points_awarded: 3,
      penalty_points: 0,
      classified_points: 0,
      multiplier: 2,
    })
    expect(points(sqlite, 'a', 'm2')).toMatchObject({ points_awarded: 1, multiplier: 1 })
    expect(points(sqlite, 'b', 'm1')).toMatchObject({ points_awarded: 3, multiplier: 1 })
    expect(points(sqlite, 'b', 'm2')).toMatchObject({ points_awarded: 1, multiplier: 2 })
    expect(leaderboard(sqlite)).toEqual([
      { user_id: 'a', total_points: 7, exact_hits: 1 },
      { user_id: 'b', total_points: 5, exact_hits: 1 },
    ])
  })

  it('dobra o total do jogo com pênalti e classificado incluídos', async () => {
    const { db, sqlite, choose } = setup()
    predict(sqlite, `('p1','a','g','fin',1,1,'home'), ('p2','b','g','fin',1,1,'home')`)
    await choose('fin')
    sqlite.exec(`UPDATE matches SET status = 'finished', home_score = 1, away_score = 1,
      penalty_winner = 'home' WHERE id = 'fin'`)

    await scoreUnprocessedMatches('c', db)

    expect(points(sqlite, 'a', 'fin')).toEqual({
      points_awarded: 3,
      penalty_points: 2,
      classified_points: 4,
      multiplier: 2,
    })
    expect(leaderboard(sqlite)).toEqual([
      { user_id: 'a', total_points: 18, exact_hits: 1 },
      { user_id: 'b', total_points: 9, exact_hits: 1 },
    ])
  })

  it('sem escolha, ninguém dobra', async () => {
    const { db, sqlite } = setup()
    predict(sqlite, `('p1','a','g','m1',0,0,NULL)`)
    sqlite.exec(
      `UPDATE matches SET status = 'finished', home_score = 2, away_score = 2 WHERE id = 'm1'`,
    )
    await scoreUnprocessedMatches('c', db)
    expect(points(sqlite, 'a', 'm1')).toMatchObject({ points_awarded: 1, multiplier: 1 })
    expect(leaderboard(sqlite)).toEqual([{ user_id: 'a', total_points: 1, exact_hits: 0 }])
  })

  it('o palpite listado traz o multiplicador para a tela somar o total do jogo', async () => {
    const { db, sqlite, choose, request } = setup()
    predict(sqlite, `('p1','a','g','m1',2,1,NULL)`)
    await choose('m1')
    sqlite.exec(
      `UPDATE matches SET status = 'finished', home_score = 2, away_score = 1 WHERE id = 'm1'`,
    )
    await scoreUnprocessedMatches('c', db)
    const res = await request('a', 'GET', '?group_id=g')
    const body = (await res.json()) as { predictions: { match_id: string; multiplier: number }[] }
    expect(body.predictions).toEqual([expect.objectContaining({ match_id: 'm1', multiplier: 2 })])
  })
})

describe('jogo em dobro: desligado no grupo', () => {
  function disable(sqlite: Sqlite) {
    sqlite.exec(`UPDATE groups SET double_match_enabled = 0 WHERE id = 'g'`)
  }

  it('escolha, listagem e remoção recusam com erro claro', async () => {
    const { request, choose, sqlite } = setup()
    disable(sqlite)
    const put = await choose('m1')
    expect(put.status).toBe(422)
    expect(await put.json()).toEqual({ error: DOUBLE_MATCH_DISABLED_MSG })
    const get = await request('a', 'GET', '/double?group_id=g')
    expect(get.status).toBe(422)
    expect(await get.json()).toEqual({ error: DOUBLE_MATCH_DISABLED_MSG })
    const del = await request('a', 'DELETE', '/double?group_id=g&match_id=m1')
    expect(del.status).toBe(422)
    expect(await del.json()).toEqual({ error: DOUBLE_MATCH_DISABLED_MSG })
  })

  it('desligar entre a checagem e a gravação recusa com 422 de desligado', async () => {
    const { request, choose, sqlite } = setup()
    sqlite.exec(`CREATE TRIGGER flip_disabled
      BEFORE INSERT ON double_matches
      BEGIN
        UPDATE groups SET double_match_enabled = 0 WHERE id = 'g';
        SELECT RAISE(IGNORE);
      END`)
    const put = await choose('m1')
    expect(put.status).toBe(422)
    expect(await put.json()).toEqual({ error: DOUBLE_MATCH_DISABLED_MSG })
    expect(
      (await request('a', 'GET', '/double?group_id=g')).status,
    ).toBe(422)
  })

  it('jogo que trava entre a checagem e a gravação recusa com 422 de travado', async () => {
    const { choose, sqlite } = setup()
    sqlite.exec(`CREATE TRIGGER lost_race BEFORE INSERT ON double_matches
      BEGIN SELECT RAISE(IGNORE); END`)
    const put = await choose('m1')
    expect(put.status).toBe(422)
    expect(await put.json()).toEqual({ error: DOUBLE_MATCH_LOCKED_MSG })
  })

  it('quem não é membro continua recebendo 403 antes do flag', async () => {
    const { choose, sqlite } = setup()
    disable(sqlite)
    const res = await choose('m1', 'x')
    expect(res.status).toBe(403)
  })

  it('a pontuação grava multiplier = 1 mesmo com escolha na tabela', async () => {
    const { db, sqlite, choose } = setup()
    predict(sqlite, `('p1','a','g','m1',2,1,NULL)`)
    await choose('m1')
    disable(sqlite)
    sqlite.exec(
      `UPDATE matches SET status = 'finished', home_score = 2, away_score = 1 WHERE id = 'm1'`,
    )

    await scoreUnprocessedMatches('c', db)

    expect(points(sqlite, 'a', 'm1')).toMatchObject({ points_awarded: 3, multiplier: 1 })
    expect(leaderboard(sqlite)).toEqual([{ user_id: 'a', total_points: 3, exact_hits: 1 }])
  })

  it('a repontuação por correção de placar limpa o dobro antigo do grupo', async () => {
    const { db, sqlite, choose } = setup()
    predict(sqlite, `('p1','a','g','m1',2,1,NULL)`)
    await choose('m1')
    sqlite.exec(
      `UPDATE matches SET status = 'finished', home_score = 2, away_score = 1 WHERE id = 'm1'`,
    )
    await scoreUnprocessedMatches('c', db)
    expect(points(sqlite, 'a', 'm1')).toMatchObject({ multiplier: 2 })

    disable(sqlite)
    sqlite.exec(
      `UPDATE matches SET home_score = 3, away_score = 1, scored_at = NULL WHERE id = 'm1'`,
    )
    await scoreUnprocessedMatches('c', db)

    expect(points(sqlite, 'a', 'm1')).toMatchObject({ points_awarded: 1, multiplier: 1 })
    expect(leaderboard(sqlite)).toEqual([{ user_id: 'a', total_points: 1, exact_hits: 0 }])
  })
})

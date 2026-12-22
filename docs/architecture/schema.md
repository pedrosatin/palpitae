# Database Schema — Palpitae

> ⚠️ **Reference only.** For the authoritative current schema structure and entity relationships, see [`graphify-out/GRAPH_REPORT.md`](../../graphify-out/GRAPH_REPORT.md) — it's automatically generated from the source code and stays in sync.

**Platform:** Cloudflare D1 (SQLite)
**Migration tool:** Wrangler D1 migrations
**UUID generation:** Application layer (`crypto.randomUUID()`)
**Timestamps:** `TEXT`, ISO 8601 UTC (e.g., `2026-05-02T14:00:00Z`)

---

## Entity Relationship Diagram

```mermaid
erDiagram
    users {
        text id PK
        text email UK
        text provider
        text provider_id
        text created_at
    }
    profiles {
        text user_id PK-FK
        text nickname
        text avatar_url
    }
    passkeys {
        text credential_id PK
        text user_id FK
        blob public_key
        integer counter
        text transports
        text device_type
        integer backed_up
        text created_at
        text last_used_at
    }
    webauthn_challenges {
        text id PK
        text purpose
        text user_id
        text challenge
        integer expires_at
    }
    competitions {
        text id PK
        text name
        text slug UK
        text external_id
        text provider
        text season
        text status
        text created_at
    }
    teams {
        text id PK
        text name
        text short_name
        text slug
        text logo_url
        text external_id
        text provider
    }
    matches {
        text id PK
        text competition_id FK
        text external_id
        text provider
        text home_team_id FK
        text away_team_id FK
        text start_time
        text status
        integer home_score
        integer away_score
        text phase
        text round
        text created_at
    }
    groups {
        text id PK
        text name
        text competition_id FK
        text owner_user_id FK
        text invite_code UK
        text payment_status
        integer max_members
        text created_at
    }
    group_members {
        text id PK
        text group_id FK
        text user_id FK
        text role
        text joined_at
    }
    predictions {
        text id PK
        text user_id FK
        text group_id FK
        text match_id FK
        integer predicted_home_score
        integer predicted_away_score
        integer points_awarded
        text created_at
        text updated_at
    }
    leaderboard {
        text group_id PK-FK
        text user_id PK-FK
        integer total_points
        integer exact_hits
        text last_updated
    }
    payments {
        text id PK
        text group_id FK
        text user_id FK
        integer amount
        text status
        text provider
        text created_at
    }

    users ||--o| profiles : "has"
    users ||--o{ passkeys : "owns"
    users ||--o{ webauthn_challenges : "register"
    users ||--o{ group_members : "joins"
    users ||--o{ predictions : "makes"
    users ||--o{ leaderboard : "ranked in"
    users ||--o{ payments : "pays"
    competitions ||--o{ matches : "contains"
    competitions ||--o{ groups : "scopes"
    teams ||--o{ matches : "plays home"
    teams ||--o{ matches : "plays away"
    groups ||--o{ group_members : "has"
    groups ||--o{ predictions : "scopes"
    groups ||--o{ leaderboard : "ranks"
    groups ||--o{ payments : "requires"
    matches ||--o{ predictions : "receives"
```

---

## Entities

### `users`

Registered users. One row per Google account.

| Column        | Type        | Notes                 |
| ------------- | ----------- | --------------------- |
| `id`          | TEXT PK     | UUID generated in app |
| `email`       | TEXT UNIQUE | From OAuth provider, lowercased; updated on every login |
| `provider`    | TEXT        | e.g., `'google'`      |
| `provider_id` | TEXT        | Provider's user ID    |
| `created_at`  | TEXT        | ISO 8601 UTC          |

Unique constraint: `(provider, provider_id)`

Unique index `idx_users_email_lower` on `lower(email)` (migration `0041`): one account per e-mail,
case-insensitive. A login whose Google e-mail belongs to another account is refused with
`auth_error=email_conflict`; neither account changes.

---

### `passkeys`

WebAuthn credentials for passwordless login (migration `0056`). Created only while the user is
already signed in with Google. `POST /auth/logout-all` does not delete these rows.

| Column          | Type        | Notes |
| --------------- | ----------- | ----- |
| `credential_id` | TEXT PK     | Base64url credential id |
| `user_id`       | TEXT FK     | References `users.id` ON DELETE CASCADE |
| `public_key`    | BLOB        | COSE public key |
| `counter`       | INTEGER     | Signature counter |
| `transports`    | TEXT        | JSON array of transports, nullable |
| `device_type`   | TEXT        | `singleDevice` or `multiDevice` |
| `backed_up`     | INTEGER     | 0/1 |
| `created_at`    | TEXT        | ISO 8601 UTC |
| `last_used_at`  | TEXT        | ISO 8601 UTC, nullable |

Index `idx_passkeys_user_id` on `user_id`. Application limit: 10 passkeys per user
(enforced in the `INSERT … SELECT … WHERE COUNT(*) < 10`).

---

### `webauthn_challenges`

One-time WebAuthn ceremony challenges (migration `0057`). Options endpoints insert a row
with a 300 s TTL and put only the row id in an HttpOnly cookie (`passkey_register` or
`passkey_login`). Verify deletes the matching unexpired row atomically and refuses reuse.

| Column       | Type    | Notes |
| ------------ | ------- | ----- |
| `id`         | TEXT PK | Random id placed in the ceremony cookie |
| `purpose`    | TEXT    | `register` or `login` |
| `user_id`    | TEXT    | Set for register; null for login |
| `challenge`  | TEXT    | WebAuthn challenge bytes (base64url) |
| `expires_at` | INTEGER | Unix seconds |

Index `idx_webauthn_challenges_expires_at` on `expires_at`. Expired rows are deleted
opportunistically when a new challenge is stored.

---

### `profiles`

Optional display info. Separated from `users` to keep auth data clean.

| Column       | Type       | Notes                   |
| ------------ | ---------- | ----------------------- |
| `user_id`    | TEXT PK FK | References `users.id`   |
| `nickname`   | TEXT       | Display name (optional) |
| `avatar_url` | TEXT       | Optional                |

---

### `competitions`

A real-world tournament (Brasileirão, Copa 2026, etc.).

| Column        | Type        | Notes                                 |
| ------------- | ----------- | ------------------------------------- |
| `id`          | TEXT PK     | UUID                                  |
| `name`        | TEXT        | e.g., `'Brasileirão 2026'`            |
| `slug`        | TEXT UNIQUE | Used as subdomain: `brasileirao`      |
| `external_id` | TEXT        | Provider's ID for sync                |
| `provider`    | TEXT        | e.g., `'api-football'`                |
| `season`      | TEXT        | e.g., `'2026'`                        |
| `status`      | TEXT        | `upcoming` \| `ongoing` \| `finished` |
| `matches_version` | INTEGER   | Contador monotônico do cache de jogos, padrão 0. Migration 0044, ADR-025 |
| `created_at`  | TEXT        | ISO 8601 UTC                          |

A migration 0044 incrementa a versão por gatilhos nas mudanças visíveis de jogos, times e regras de pênaltis. Alterações de contexto também devolvem à fila de pontuação o jogo e, em fase eliminatória, seus pares.

---

### `teams`

Football teams. Provider-agnostic via `external_id + provider`.

| Column        | Type    | Notes              |
| ------------- | ------- | ------------------ |
| `id`          | TEXT PK | UUID               |
| `name`        | TEXT    | Full name          |
| `short_name`  | TEXT    | Abbreviation       |
| `slug`        | TEXT    | URL-safe name      |
| `logo_url`    | TEXT    | Image URL          |
| `external_id` | TEXT    | Provider's team ID |
| `provider`    | TEXT    | Data provider      |

Unique constraint: `(external_id, provider)`

---

### `matches`

A game between two teams within a competition.

| Column           | Type    | Notes                                            |
| ---------------- | ------- | ------------------------------------------------ |
| `id`             | TEXT PK | UUID                                             |
| `competition_id` | TEXT FK | References `competitions.id`                     |
| `external_id`    | TEXT    | Provider's match ID                              |
| `provider`       | TEXT    | Data provider                                    |
| `home_team_id`   | TEXT FK | References `teams.id`                            |
| `away_team_id`   | TEXT FK | References `teams.id`                            |
| `start_time`     | TEXT    | `YYYY-MM-DDTHH:MM:SSZ`, no milliseconds (migration 0043 trigger) — **the prediction lock boundary** |
| `status`         | TEXT    | `scheduled` \| `live` \| `finished`              |
| `home_score`     | INTEGER | `NULL` until the match is `live` or `finished` (live partial scores are stored for the round snapshot) |
| `away_score`     | INTEGER | `NULL` until the match is `live` or `finished` (live partial scores are stored for the round snapshot) |
| `phase`          | TEXT    | `group` \| `round_of_16` \| `quarter_final` etc. |
| `round`          | TEXT    | e.g., `'5'`, `'LAST_16'`; never null (migration 0043 trigger) |
| `postponed`      | INTEGER | `1` while the provider reports the match as postponed, suspended or cancelled (migration 0013) |
| `locked_at`      | TEXT    | `NULL` until the sync sees the match started or the stored row already locked by time. Never cleared. Holds the sync time (ADR-023) |
| `created_at`     | TEXT    | ISO 8601 UTC                                     |

Unique constraint: `(external_id, provider)`

Triggers `matches_format_insert` and `matches_format_update` (migration 0043, no table rebuild, ADR-013) reject a `start_time` outside `YYYY-MM-DDTHH:MM:SSZ`, `status = 'finished'` without both `home_score` and `away_score`, and a null `round`. On update each rule only applies to the column being changed, so an older row outside the format still accepts writes that do not touch it.

> O palpite trava quando `matches.locked_at` está preenchido, o status é `live` ou `finished`, ou o horário passou com `postponed = 0`. O SQL compara horários em segundos, como o formato de `start_time`. No upsert, os dois provedores preenchem `locked_at` se a linha anterior já estava travada por horário, se o status local indica início ou se o provedor informa início. Adiamento, cancelamento e horário mais tarde preservam essa trava. Um adiamento que o sync vê antes do kickoff mantém a edição aberta, e um adiamento anunciado depois desse sync deixa o jogo travado. A trava continua fora de `predictions`, conforme os ADR-004 e ADR-023.

#### Ciclo da partida

Os dois provedores usam `MATCH_UPSERT_SQL`, definido em `api/src/matches/sync.ts` e importado por `espnSync.ts`. Um `CANCELLED` depois do kickoff preserva a trava por horário da linha anterior, mesmo sem confirmação de início. O sync grava jogo em andamento com placar como `live` (parcial para o snapshot da rodada) e sem placar como `scheduled` com `locked_at`.

| Estado | `status` | `postponed` | `locked_at` | Placar | `scored_at` |
| --- | --- | --- | --- | --- | --- |
| Agendado | `scheduled` | 0 | nulo | nulo | nulo |
| Em andamento com placar do provedor | `live` | 0 | preenchido quando o sync viu o início; senão o horário trava | parcial | nulo |
| Em andamento sem placar, ou encerrado sem placar no provedor | `scheduled` | 0 | preenchido quando o sync viu o início; senão o horário trava | nulo | nulo |
| Adiado ou cancelado visto antes do horário | `scheduled` | 1 | nulo | nulo | nulo |
| Adiado ou cancelado visto depois do horário | `scheduled` | 1 | preenchido | nulo | nulo |
| Suspenso ou abandonado depois do início | `scheduled` | 1 | preenchido | nulo | nulo |
| Encerrado | `finished` | 0 | preenchido (depois do fallback da ESPN, no sync seguinte) | completo | nulo até a pontuação |

Transições:

- Agendado → em andamento (`live` com placar, ou `scheduled` travado sem placar) → encerrado. Resultado final exige status final do provedor e os dois placares. O 0-0 que a football-data manda em adiado e cancelado e um `FINISHED` sem placar não são gravados.
- Adiado, cancelado ou suspenso → agendado: o provedor tira o status com a data nova, `postponed` volta a 0 e `start_time` passa a valer. Enquanto `postponed = 1`, `start_time` guarda o último horário conhecido (ADR-013).
- Encerrado → encerrado com outro placar, pênaltis, times ou fase: correção; `scored_at` volta a nulo e a pontuação refaz os pontos.
- Encerrado → qualquer estado não final: recusado pelo upsert. Uma resposta atrasada, inclusive um final sem placar, não desfaz o resultado.
- `locked_at` nunca volta a nulo. O primeiro sync após o horário vencido grava a trava da linha anterior, mesmo se o provedor repetir o mesmo estado. Os próximos syncs sem mudança continuam sem gravar.
- O fallback da ESPN (ADR-016) leva um jogo da football-data ao encerrado com `postponed = 0`, mesmo que a football-data ainda o mostre adiado ou suspenso.

Cancelado segue como adiado, sem placar nem pontuação. Se a linha anterior já estava travada por horário, o cancelamento preserva a trava. O jogo sai das consultas de resultado pendente que excluem adiados, como o resgate do poller após a janela ativa, os jogos ao vivo do painel, `overdue_no_score` e as pendências da rodada. O poller ainda o consulta na varredura de atrasados a cada 3 horas, até 7 dias depois do último horário conhecido. Essa consulta pode detectar a remarcação antes da descoberta diária. O jogo continua impedindo o encerramento da competição.

---

### `groups`

A private competition created by a user for a specific competition.

| Column           | Type        | Notes                            |
| ---------------- | ----------- | -------------------------------- |
| `id`             | TEXT PK     | UUID                             |
| `name`           | TEXT        | Display name                     |
| `competition_id` | TEXT FK     | References `competitions.id`     |
| `owner_user_id`  | TEXT FK     | References `users.id`            |
| `invite_code`    | TEXT UNIQUE | Public join link token           |
| `public_id`      | TEXT UNIQUE | Link de pedido de entrada (32 hex; migration 0051) |
| `join_requests_enabled` | INTEGER | 1 = aceita pedidos pelo link (default) |
| `double_match_enabled` | INTEGER | 1 = jogo em dobro ligado (default; migration 0062) |
| `payment_status` | TEXT        | `pending` \| `paid` \| `expired` |
| `max_members`    | INTEGER     | Default 50, max 50               |
| `created_at`     | TEXT        | ISO 8601 UTC                     |
| `deleted_at`     | TEXT        | Exclusão pelo dono (migration 0006) |

- `payment_status`: reservado, sem efeito. Nenhum código lê ou grava a coluna; todo grupo fica com o default `pending`, que não bloqueia nenhum fluxo.
- `double_match_enabled`: opt-out do jogo em dobro (ADR-036). Nasce ligado, o dono desliga na criação ou nas configurações (`PATCH /groups/:id`), e o `MULTIPLIER_SQL` da pontuação lê o flag no mesmo `SELECT` da escolha.
- `max_members`: só `POST /groups/join` lê o valor, no `INSERT` da entrada, e recusa quem passaria do limite. Nenhuma rota altera a coluna, então todo grupo usa o default 50.
- `owner_user_id`: sem cascata para `users`. A exclusão de conta pelo operador (`DELETE /admin/users/:id`, ADR-026) passa o grupo ao membro ativo de `joined_at` mais antigo, sem contar banidos nem a própria conta, com desempate pelo menor `user_id`. Grupo sem outro membro ativo é apagado. Vale também para grupo com `deleted_at`.
- `deleted_at`: `DELETE /groups/:id` grava a data. O grupo some das rotas e para de receber pontuação e ranking; pontos e ranking ficam como estavam no momento da exclusão.
- Tetos por usuário: 20 grupos ativos criados e 50 participações ativas (`api/src/groups/groupCaps.ts`). `POST /groups` e `POST /groups/join` contam as linhas de `group_members` do usuário em grupos sem `deleted_at`, dentro do `INSERT`, e recusam com 409 quem passaria do teto.

---

### `email_reminder_sends`

Registro do lembrete diário por e-mail (migration 0036, ADR-020). No máximo uma linha por usuário e dia.

| Column          | Type    | Notes                           |
| --------------- | ------- | ------------------------------- |
| `user_id`       | TEXT FK | References `users.id`           |
| `reminder_date` | TEXT    | Dia em Brasília, YYYY-MM-DD     |
| `created_at`    | TEXT    | Instante da reserva, UTC        |

Primary key: `(user_id, reminder_date)`. A linha reserva o envio. O aceite do provedor mantém a linha. A execução apaga a linha de quem ficou sem aceite, inclusive quando o lote aborta por exceção. O cron apaga as linhas com mais de 7 dias. O dia mais recente de cada usuário ordena a fila de envio quando o teto não cobre todos.

---

### `group_members`

Users in a group.

| Column      | Type    | Notes                  |
| ----------- | ------- | ---------------------- |
| `id`        | TEXT PK | UUID                   |
| `group_id`  | TEXT FK | References `groups.id` |
| `user_id`   | TEXT FK | References `users.id`  |
| `role`      | TEXT    | `owner` \| `member`, derivado de `groups.owner_user_id` (migration 0045) |
| `joined_at` | TEXT    | ISO 8601 UTC           |

Unique constraint: `(group_id, user_id)`

`role` vale `owner` só para a linha de `groups.owner_user_id`. Os gatilhos da migration 0045 mantêm isso: `groups_owner_role_sync` acompanha a troca do dono, e `group_members_role_insert` e `group_members_role_update` regravam o valor derivado no lugar de um papel incoerente, sem recusar a escrita (ADR-026). A autorização das ações de dono continua lendo `groups.owner_user_id`.

---

### `predictions`

A user's score prediction for a match within a group.

| Column                 | Type    | Notes                               |
| ---------------------- | ------- | ----------------------------------- |
| `id`                   | TEXT PK | UUID                                |
| `user_id`              | TEXT FK | References `users.id`               |
| `group_id`             | TEXT FK | References `groups.id`              |
| `match_id`             | TEXT FK | References `matches.id`             |
| `predicted_home_score` | INTEGER |                                     |
| `predicted_away_score` | INTEGER |                                     |
| `points_awarded`       | INTEGER | Default 0; set after match finishes |
| `created_at`           | TEXT    | ISO 8601 UTC                        |
| `updated_at`           | TEXT    | ISO 8601 UTC                        |

Unique constraint: `(user_id, group_id, match_id)` — one prediction per user per match per group.

---

### `leaderboard`

Materialized ranking per group. Updated when matches finish or scores change.

Apagar um jogo direto no banco leva os palpites dele em cascata, mas deixa os pontos no ranking de quem não tem outro palpite no grupo. A remoção pelo operador (`DELETE /admin/matches/:id`, ADR-026) refaz o ranking de todos os grupos não excluídos da competição na mesma transação.

| Column         | Type       | Notes                                      |
| -------------- | ---------- | ------------------------------------------ |
| `group_id`     | TEXT PK FK | References `groups.id`                     |
| `user_id`      | TEXT PK FK | References `users.id`                      |
| `total_points` | INTEGER    | Accumulated score                          |
| `exact_hits`   | INTEGER    | Count of 3-point predictions (tie-breaker) |
| `last_updated` | TEXT       | ISO 8601 UTC                               |

Composite PK: `(group_id, user_id)`

> Tie-breaker order: total_points → exact_hits → earliest prediction `updated_at` (queried from `predictions` table when needed).

---

### `payments`

Reservada para cobrança, sem efeito. Nenhum código lê ou grava a tabela, e nenhuma rota condiciona a criação ou a entrada em grupo a pagamento.

| Column       | Type    | Notes                           |
| ------------ | ------- | ------------------------------- |
| `id`         | TEXT PK | UUID                            |
| `group_id`   | TEXT FK | References `groups.id`          |
| `user_id`    | TEXT FK | References `users.id`           |
| `amount`     | INTEGER | In centavos (BRL)               |
| `status`     | TEXT    | `pending` \| `paid` \| `failed` |
| `provider`   | TEXT    | Payment provider name           |
| `created_at` | TEXT    | ISO 8601 UTC                    |

---

### `competition_radar` / `competition_radar_daily`

Snapshot diário do radar de competições (migration 0014, ADR-014). **Fora do
domínio do produto**: nada aqui alimenta grupos, jogos ou palpites — é insumo do
dashboard admin `/admin/oportunidades`, e por isso não tem FK para
`competitions`. Escrito pelo sync diário do radar (`radar/sync.ts`, coletado no
GitHub Actions e aplicado via wrangler — ADR-015).

`competition_radar` — uma linha por (provider, competição, temporada):

| Column        | Type       | Notes                                                        |
| ------------- | ---------- | ------------------------------------------------------------ |
| `id`          | TEXT PK    | Determinístico: `provider:external_id:season`                 |
| `sport`       | TEXT       | `football` hoje; a tabela já nasce multi-esporte              |
| `provider`    | TEXT       | `espn` (não é o provider do produto; ver ADR-015)             |
| `external_id` | TEXT       | Id da liga no provider                                        |
| `name`        | TEXT       | Nome no provider (`CONMEBOL Libertadores`)                    |
| `country`     | TEXT       | `World` para torneios internacionais                          |
| `type`        | TEXT       | `League` \| `Cup`, como vem do provider                       |
| `season`      | TEXT       | Ano da temporada corrente                                     |
| `starts_on` / `ends_on` | TEXT | Janela do torneio (YYYY-MM-DD); deriva o status          |
| `is_current`  | INTEGER    | Reconstruído a cada sync — saiu do catálogo, deixa de valer; slug que falhou na coleta mantém o valor anterior |
| `wiki_article`| TEXT       | Artigo canônico da pt.wikipedia; NULL = sem sinal de interesse |
| `last_seen_at`| TEXT       | Frescor do snapshot (a UI avisa se passar de 30h)             |

`competition_radar_daily` — série diária, PK `(radar_id, day)`:

| Column          | Type    | Notes                                                    |
| --------------- | ------- | -------------------------------------------------------- |
| `matches_today` | INTEGER | Jogos da competição naquela data (oferta)                 |
| `pageviews`     | INTEGER | Acessos ao artigo na pt.wikipedia (interesse); NULL se não coletado |

---

## Scoring Rules (encoded in application logic)

| Result                          | Points |
| ------------------------------- | ------ |
| Exact score                     | 3      |
| Correct outcome (win/draw/loss) | 1      |
| Wrong                           | 0      |

---

## Initial Migration SQL

> File: `migrations/0001_initial_schema.sql`

```sql
PRAGMA foreign_keys = ON;

-- Users & Auth
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (provider, provider_id)
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  nickname TEXT,
  avatar_url TEXT
);

-- Competitions & Teams
CREATE TABLE IF NOT EXISTS competitions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  external_id TEXT,
  provider TEXT,
  season TEXT,
  status TEXT NOT NULL CHECK (status IN ('upcoming', 'ongoing', 'finished')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_name TEXT,
  slug TEXT NOT NULL,
  logo_url TEXT,
  external_id TEXT,
  provider TEXT,
  UNIQUE (external_id, provider)
);

-- Matches
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  competition_id TEXT NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  home_team_id TEXT NOT NULL REFERENCES teams(id),
  away_team_id TEXT NOT NULL REFERENCES teams(id),
  start_time TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'live', 'finished')),
  home_score INTEGER,
  away_score INTEGER,
  phase TEXT,
  round TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (external_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_matches_competition ON matches(competition_id);
CREATE INDEX IF NOT EXISTS idx_matches_start_time ON matches(start_time);
CREATE INDEX IF NOT EXISTS idx_matches_status ON matches(status);

-- Groups
CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  competition_id TEXT NOT NULL REFERENCES competitions(id),
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  invite_code TEXT NOT NULL UNIQUE,
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'expired')),
  max_members INTEGER NOT NULL DEFAULT 50 CHECK (max_members <= 50),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_groups_competition ON groups(competition_id);

-- Group Members
CREATE TABLE IF NOT EXISTS group_members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_members_group ON group_members(group_id);
CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id, group_id);

-- Predictions
CREATE TABLE IF NOT EXISTS predictions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  predicted_home_score INTEGER NOT NULL,
  predicted_away_score INTEGER NOT NULL,
  points_awarded INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, group_id, match_id)
);

CREATE INDEX IF NOT EXISTS idx_predictions_group
  ON predictions(group_id, user_id, points_awarded, penalty_points, classified_points);
CREATE INDEX IF NOT EXISTS idx_predictions_match ON predictions(match_id);

-- Leaderboard (Materialized)
CREATE TABLE IF NOT EXISTS leaderboard (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  total_points INTEGER NOT NULL DEFAULT 0,
  exact_hits INTEGER NOT NULL DEFAULT 0,
  last_updated TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_group ON leaderboard(group_id);

-- Live round partial (materialized by the poller/drain; O(1) read)
CREATE TABLE IF NOT EXISTS live_round_snapshots (
  group_id TEXT PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
  competition_id TEXT NOT NULL REFERENCES competitions(id),
  round TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  payload TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_live_round_snapshots_comp_round
  ON live_round_snapshots(competition_id, round);

-- Exact milestones (5, 15, 30 placares exatos por membro e grupo)
-- `round` nulo = backfill na primeira leitura do grupo (sem destaque).
-- Texto = rodada de referência em que o marco foi observado pela primeira vez.
CREATE TABLE IF NOT EXISTS exact_milestones (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  threshold INTEGER NOT NULL CHECK (threshold IN (5, 15, 30)),
  round TEXT,
  recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (group_id, user_id, threshold)
);

CREATE INDEX IF NOT EXISTS idx_exact_milestones_group ON exact_milestones(group_id);
CREATE INDEX IF NOT EXISTS idx_exact_milestones_user ON exact_milestones(user_id);

CREATE TABLE IF NOT EXISTS exact_milestones_initialized (
  group_id TEXT PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
  initialized_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Agregado de raridade por jogo (compartilhado entre grupos; ADR-029).
-- Recalcula quando matches.scored_at diverge de scored_at_snapshot.
CREATE TABLE IF NOT EXISTS match_score_rarity (
  match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
  tipster_count INTEGER NOT NULL CHECK (tipster_count >= 0),
  exact_count INTEGER NOT NULL CHECK (exact_count >= 0),
  scored_at_snapshot TEXT NOT NULL,
  computed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Unlikely exact scores (raridade na competição: X=10%, M=10 total e M=10 fora do grupo)
-- Congela tipster_count, exact_tipster_count e outside_tipster_count na primeira observação (ADR-029).
CREATE TABLE IF NOT EXISTS unlikely_exacts (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  round TEXT NOT NULL,
  tipster_count INTEGER NOT NULL CHECK (tipster_count >= 10),
  exact_tipster_count INTEGER NOT NULL CHECK (exact_tipster_count >= 1),
  outside_tipster_count INTEGER NOT NULL CHECK (outside_tipster_count >= 10),
  home_score INTEGER NOT NULL,
  away_score INTEGER NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (group_id, user_id, match_id)
);

CREATE INDEX IF NOT EXISTS idx_unlikely_exacts_group_round
  ON unlikely_exacts(group_id, round);
CREATE INDEX IF NOT EXISTS idx_unlikely_exacts_user
  ON unlikely_exacts(user_id);

-- Payments
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'failed')),
  provider TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_payments_group ON payments(group_id);
```

### Conclusão da importação de palpites

`group_members.predictions_import_completed` registra se o membro já importou ao menos um palpite para aquele grupo. O marcador é gravado no mesmo batch dos palpites e aparece como `import_completed` somente na listagem autenticada dos próprios palpites. A interface recolhe o seletor e permite reabri-lo com "Importar de novo". Importações anteriores à migração 0024 não podem ser identificadas pelos palpites existentes e não recebem preenchimento retroativo.

A marca sai junto com a linha de `group_members`. Quem sai do grupo e volta mantém os palpites, mas a marca volta a 0 e o seletor de importação aparece aberto de novo. Comportamento aceito (ADR-026).

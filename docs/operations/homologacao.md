# Homologação

Ambiente para testar a branch `dev` no celular, com HTTPS e domínio próprio, antes de mesclar na `main`. Todo push na `dev` publica aqui; o PR de uma feature mira a `dev`, e a `dev` vai para a `main` quando a homologação aprova. Só tem dados fictícios e não chama nenhum serviço externo além do login com Google.

| Peça | Homologação | Produção |
| --- | --- | --- |
| Web | `https://homolog.palpitae.com.br`, projeto Pages `palpitae-web-homolog` | `palpitae.com.br`, `palpitae-web` |
| API | `https://api.homolog.palpitae.com.br`, Worker `palpitae-api-homolog` (`[env.homolog]` do `api/wrangler.toml`) | `api.palpitae.com.br`, `palpitae-api` |
| D1 | `palpitae-homolog`, só com `api/seeds/demo.sql` | `palpitae` |
| Analytics Engine | `palpitae_events_homolog` | `palpitae_events` |
| R2 / export diário | nenhum: o export fica desligado | `palpitae-events` |
| Cron Triggers | nenhum; o tick roda por `POST /offline/tick` | 4 |
| Deploy | `.github/workflows/deploy-homolog.yml`, no push para `dev` ou à mão | `deploy-api.yml` e `deploy-web.yml`, no push para `main` |

## Como a homologação se separa da produção

- **Cookies.** O cookie de sessão da produção vale para `.palpitae.com.br` e também chega aos hosts da homologação. Por isso a homologação grava e lê cookies com o prefixo `homolog_` (`COOKIE_PREFIX`), no domínio `.homolog.palpitae.com.br`, que a produção não recebe. Na API, o domínio sai do `BASE_URL`, sem o primeiro rótulo. Nas Pages Functions, sai de `COOKIE_DOMAIN`. As duas sessões convivem no mesmo navegador.
- **Sem rede externa.** `OFFLINE_MODE = "1"` desliga football-data, ESPN, Resend, Mailjet, Wikipedia e a API da Cloudflare. Os crons não sincronizam, não mandam e-mail e não exportam. Além disso, o `fetch` global do Worker passa a recusar qualquer host fora do login com Google (`api/src/offline/mode.ts`), o que cobre também as rotas de admin, como o sync manual e o radar. Uma chamada barrada aparece no log como `[offline] Chamada externa bloqueada: <host>`.
- **Sem cron.** O plano grátis permite 5 Cron Triggers por conta, e a produção e outro Worker já usam os 5 (`api/src/crons.ts`). A pontuação, o snapshot da parcial ao vivo e o ranking rodam pelo tick offline (`api/src/offline/tick.ts`), disparado por `POST /offline/tick`.
- **Fora da busca.** A API manda `X-Robots-Tag: noindex` em toda resposta (`NOINDEX = "1"`). O build da web com `VITE_HOMOLOG=1` grava um `robots.txt` com `Disallow: /`, põe o `noindex` no `_headers` e mostra a faixa "HOMOLOGAÇÃO". O GA e a TBBC ficam vazios, e o build recusa GA com `VITE_HOMOLOG=1`.
- **Segredos próprios.** `JWT_SECRET`, `PROXY_SHARED_SECRET` e `OFFLINE_TICK_TOKEN` foram gerados só para a homologação. O client do Google OAuth é o mesmo da produção.

## Variáveis

Worker (`[env.homolog.vars]` no `api/wrangler.toml`): `BASE_URL`, `FRONTEND_URL`, `FRONTEND_WORKER_ZONE`, `COOKIE_PREFIX`, `OFFLINE_MODE`, `NOINDEX` e `RESULT_OVERDUE_ALERT = "0"`.

Secrets do Worker: `JWT_SECRET`, `PROXY_SHARED_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ADMIN_EMAIL` e `OFFLINE_TICK_TOKEN`. `FOOTBALL_API_KEY`, `RESEND_API_KEY` e `MAILJET_*` ficam de fora de propósito.

Projeto Pages `palpitae-web-homolog`, com as mesmas variáveis em produção e em preview:

| Variável | Valor |
| --- | --- |
| `API_URL` | `https://api.homolog.palpitae.com.br` |
| `SITE_URL` | `https://homolog.palpitae.com.br` |
| `COOKIE_PREFIX` | `homolog_` |
| `COOKIE_DOMAIN` | `.homolog.palpitae.com.br` |
| `PROXY_SHARED_SECRET` | secret, mesmo valor do Worker |

O projeto `palpitae-web` da produção não tem nenhuma delas e usa os padrões da produção (`web/functions/_deployEnv.ts`).

Os valores de `PROXY_SHARED_SECRET` e `OFFLINE_TICK_TOKEN` ficam fora do Git, em `.scratch/homologacao/.secrets.env` do checkout principal. Para trocar um segredo, gere outro e grave nos dois lugares:

```bash
cd api
npx wrangler secret put OFFLINE_TICK_TOKEN --env homolog --config ./wrangler.toml
```

## Comandos

Todo comando do Wrangler sobre a API roda de `api/`, com `--env homolog --config ./wrangler.toml`. Todo comando de D1 nomeia `palpitae-homolog`. Sem `--env homolog`, o Wrangler mira a produção.

```bash
cd api
D1="npx wrangler d1 execute palpitae-homolog --remote --env homolog --config ./wrangler.toml"
set -a; . ../.scratch/homologacao/.secrets.env; set +a   # do checkout principal
TICK() { curl -sS -X POST -H "Authorization: Bearer $OFFLINE_TICK_TOKEN" https://api.homolog.palpitae.com.br/offline/tick; echo; }
```

Deploy manual, igual ao do workflow:

```bash
npx wrangler d1 migrations apply palpitae-homolog --remote --env homolog --config ./wrangler.toml
npx wrangler deploy --env homolog --config ./wrangler.toml
cd ../web
VITE_API_URL=/api VITE_AUTH_URL=https://api.homolog.palpitae.com.br \
  VITE_GA_MEASUREMENT_ID= VITE_TBBC_SITE_KEY= VITE_HOMOLOG=1 npm run build
npm run csp:verify
npx wrangler pages deploy dist --project-name=palpitae-web-homolog --branch=main
```

Logs do Worker (o nome já tem o sufixo, então sem `--env`):

```bash
npx wrangler tail palpitae-api-homolog
```

### Reiniciar a demonstração

```bash
$D1 --file seeds/demo.sql
TICK
```

O seed reescreve horários, placares, palpites, dobros, ranking e parcial do grupo demo. Os horários são relativos ao momento em que ele roda: as rodadas 1 e 2 ficam 40 e 12 dias atrás, Fogo x Sol começa 30 minutos antes e fica ao vivo, Lua x Terra fica 2 dias à frente e Aranha x Água, 3 dias. Quem entrou no grupo continua membro, mas perde os palpites. O tick refaz o snapshot da parcial.

O grupo demo é "Bolão Demo da Galera", com o código `HMLG-2727` e o link `https://homolog.palpitae.com.br/convite/HMLG-2727`. Ana, Bia e Caio são usuários fictícios com palpites. O ranking semeado é Ana 10, Caio 6 e Bia 3, o mesmo que a pontuação calcula a partir dos palpites.

### Avançar a demonstração

Cada mudança de placar só aparece na parcial depois do tick.

```bash
# Gol no jogo ao vivo: Fogo 2 x 0 Sol.
$D1 --command "UPDATE matches SET home_score = 2, away_score = 0 WHERE id = 'demo-m5'"
TICK

# Começa Lua x Terra, que aceitava palpite e dobro até agora.
$D1 --command "UPDATE matches SET status = 'live', start_time = strftime('%Y-%m-%dT%H:%M:00Z', 'now', '-1 minute'), home_score = 0, away_score = 0 WHERE id = 'demo-m6'"
TICK

# Encerra Fogo x Sol: o tick pontua, atualiza o ranking e tira o jogo da parcial.
$D1 --command "UPDATE matches SET status = 'finished' WHERE id = 'demo-m5'"
TICK

# Encerra a rodada 3 inteira, para o card de fim de rodada.
$D1 --command "UPDATE matches SET status = 'finished', home_score = COALESCE(home_score, 1), away_score = COALESCE(away_score, 1), start_time = MIN(start_time, strftime('%Y-%m-%dT%H:%M:00Z', 'now', '-2 hours')) WHERE competition_id = 'demo-comp' AND round = '3'"
TICK
```

O tick devolve um resumo, por exemplo `{"competitions":1,"matchesScored":1,"unfinished":0,"snapshot":{"upserted":0,"deleted":0,"skipped":false},"failures":0}`. Sem token, ou com token errado, a resposta é 401. Fora do modo offline, a rota responde 404.

## Passos do operador

1. **Google Cloud**, no client OAuth da produção (projeto do Palpitaê):
   - origem JavaScript autorizada: `https://homolog.palpitae.com.br`;
   - URI de redirecionamento autorizado: `https://api.homolog.palpitae.com.br/auth/callback`. O caminho é `/auth/callback`, o mesmo da produção (`api/src/auth/router.ts`), e não `/auth/google/callback`.
2. **DNS na Cloudflare**, zona `palpitae.com.br`: criar o registro `CNAME homolog → palpitae-web-homolog.pages.dev`, com proxy ligado. O domínio já está ligado ao projeto Pages e espera esse registro (status `pending`, "CNAME record not set"). O token do Wrangler só lê a zona, então não consegue criar o registro. O host da API (`api.homolog`) foi criado pelo Workers Custom Domain, já com certificado, num deploy local. O `wrangler.toml` não declara a rota, como na produção: o token do CI não tem permissão de escrever rotas na zona, e o deploy com `routes` falha nesse passo. O domínio continua ligado ao Worker entre deploys. Se precisar recriá-lo, use o painel (Workers > `palpitae-api-homolog` > Settings > Domains & Routes).
3. **GitHub**: o workflow usa os mesmos secrets `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` da produção. O token precisa de permissão de edição em Workers, D1 e Pages, como o da produção já tem.

## Certificado do host aninhado

O Universal SSL grátis cobre `palpitae.com.br` e `*.palpitae.com.br`, mas não `api.homolog.palpitae.com.br`. O Workers Custom Domain emite um certificado próprio para o hostname, inclusive com mais de um nível, sem Advanced Certificate Manager ([documentação](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)). Em 10/12/2026 o certificado saiu poucos minutos depois do primeiro deploy, no plano grátis. Se um dia não sair, o plano B é `api-homolog.palpitae.com.br` com `COOKIE_DOMAIN = ".homolog.palpitae.com.br"` no Worker. A API aceita essa variável, e um teste a cobre.

## Limites conhecidos

- Não há tick automático. A parcial e a pontuação só andam quando alguém chama `POST /offline/tick`.
- Os guias e o sitemap da homologação apontam o canonical para `palpitae.com.br`. Isso é de propósito: a busca deve indexar só a produção.
- E-mails não saem. Sem `RESEND_API_KEY`, o convite de nova temporada é pulado, e os lembretes nem rodam. O que tentasse enviar mesmo assim seria barrado pelo guarda do `fetch`.

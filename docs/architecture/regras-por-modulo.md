# Regras da API e da interface

## [api/src/auth/cookies.ts](../../api/src/auth/cookies.ts)

**`cookieDomain`**

Domínio dos cookies. Sem `COOKIE_DOMAIN`, é o host do BASE_URL sem o primeiro
rótulo: `api.palpitae.com.br` vira `.palpitae.com.br`, que o site também lê.
Sem HTTPS (dev local) o cookie fica preso ao host.

## [api/src/d1Intercept.ts](../../api/src/d1Intercept.ts)

**`D1StatementMethod`**

Métodos de `D1PreparedStatement` que mandam a consulta ao D1.

## [api/src/groups/competitionStatus.ts](../../api/src/groups/competitionStatus.ts)

**`TITLE_FINAL_PHASES`**

Fases que decidem o título de uma copa. `FINAL` vale para as copas da
football-data e da ESPN, para o Paulista e para o Gaúcho. O Mineiro decide o
título em `PLAYOFFS_FINAL`. O Carioca 2026 decide na final da Taça Guanabara.
As finais paralelas da Taça Rio, do Troféu Inconfidência e do Farroupilha
ficam de fora. Os formatos estão nos spikes em `docs/architecture/spike-espn-*.md`.

Revise esta lista antes de cadastrar um estadual ou outra copa: a descoberta
grava 'finished' na coluna com base nela, e a competição encerrada por engano
não volta sozinha (sai da descoberta e não recebe mais jogos novos).

**`PARTIAL_CALENDAR_LEAGUE_IDLE_DAYS`**

Liga de provedor sem calendário completo (a descoberta da ESPN só enxerga de
ontem até hoje + 7 dias) só acaba depois deste tempo sem jogo novo. Data FIFA
ou pausa de Copa do Mundo deixam a liga dias sem jogo gravado pendente, e uma
pausa de Copa pode passar de 50 dias. 60 dias sem jogo, mais os 7 dias que a
descoberta enxerga adiante, ainda separam a pausa do fim da temporada.

**`SQL_NOW`**

Expressão SQL do instante atual no formato de `matches.start_time`.

## [api/src/groups/joinRequests.ts](../../api/src/groups/joinRequests.ts)

**`PUBLIC_ID_RE`**

Formato do identificador público: 32 hex minúsculos (UUID sem hífens).

## [api/src/groups/liveMatches.ts](../../api/src/groups/liveMatches.ts)

**`liveMatchesBinds`**

Binds na ordem exigida por `LIVE_MATCHES_SQL`.

## [api/src/groups/membership.ts](../../api/src/groups/membership.ts)

**`isPilotBlockedForCaller`**

Quem não é membro não tem linha de membresia com a visibilidade: só esse caso precisa da segunda consulta.

## [api/src/groups/unlikelyExacts.ts](../../api/src/groups/unlikelyExacts.ts)

**`RARITY_RESERVE_TTL_SECONDS`**

TTL da reserva `computing` em `match_score_rarity` (segundos).

**`findUnlikelyCandidates`**

Descobre candidatos a partir das leituras do lote da rodada. Só volta ao banco
quando algum agregado precisa ser calculado.

## [api/src/matches/defaultRound.ts](../../api/src/matches/defaultRound.ts)

**`LEFTOVER_ROUND_AGE_DAYS`**

Regra única da rodada padrão (`default_round`), usada por `GET /matches`,
`GET /predictions/user` e pela contagem de palpites pendentes da home.

Candidata = rodada com algum jogo no futuro (`MAX(start_time) > now`). Entre as
candidatas vence a de menor `MAX(start_time)`, exceto as rodadas que ficaram
para trás: aquelas em que a maioria dos jogos começou há mais de
`LEFTOVER_ROUND_AGE_DAYS` dias. Elas vão para o fim da fila. Se todas as
candidatas ficaram para trás (fim de temporada com um jogo remarcado), a
ordem volta a ser só o `MAX(start_time)`.

Um jogo remarcado para semanas depois mantém a rodada antiga aberta.
No Brasileirão 2026 a rodada 21 tinha 9 jogos encerrados entre julho e outubro
e Chapecoense × Vasco remarcado para 14/11, antes do último jogo da rodada 35.
Pela regra antiga o grupo abria na 21. O jogo remarcado continua visível pela
dica da aba Palpitar e entra na contagem de pendentes.

Rodada em andamento tem jogos recentes ou futuros, então não fica para trás.
Mata-mata de ida e volta numa mesma rodada tem metade dos jogos na ida.
Metade não é maioria, então a rodada segue padrão até a volta.

O "começou" é só pelo horário (`start_time <= now - 7 dias`), sem olhar
`status` nem `postponed`. Adiado guarda o horário original (ADR-013), e esse
horário passado conta como jogo antigo da rodada.

O front repete só o "ficou para trás" em `web/src/lib/rounds.ts`
(`rescheduledOpenByRound`) para a dica de jogo remarcado. A rodada padrão
chega pronta no `default_round`.

## [api/src/matches/espnFallback.ts](../../api/src/matches/espnFallback.ts)

**`matchesEvent`**

Um evento ESPN casa com um jogo interno quando o kickoff está dentro da
tolerância E os nomes normalizados de ambos os times se contêm. Falta de
qualquer lado (data inválida, competitor ausente) → não casa (fail-closed).

## [api/src/matches/mataMataVectors.ts](../../api/src/matches/mataMataVectors.ts)

**`MataMataSide`**

Formato dos vetores de ouro do mata-mata em `test-vectors/mata-mata.json`.
O mesmo arquivo é lido pelo teste da API e pelo do web.

**`MataMataRole`**

Papel no confronto; `null` = fora do mata-mata (sem `tie_role` no web).

## [api/src/matches/matchPollingWindow.ts](../../api/src/matches/matchPollingWindow.ts)

**`LATE_SWEEP_WINDOW_MS`**

Varredura de atrasados: jogos sem resultado que saíram da janela ativa (adiados)
ou do resgate de 24 h (os demais) continuam sendo consultados até 7 dias depois
do último horário conhecido, a cada 3 h, uma rodada (football-data) ou um dia
(ESPN) por vez.

## [api/src/matches/providerWork.ts](../../api/src/matches/providerWork.ts)

**`requeueStatement`**

Devolve o item à fila com o prazo e as tentativas dados, ou o marca falhado
quando as tentativas chegam ao teto. Solta o lease, desde que ainda seja de
quem executou o item.

**`releaseStatement`**

Devolve à fila um item reclamado que o saldo não deixou começar: volta a
`pending` e solta o lease, sem mexer em tentativas, prazo nem último erro. O
provedor não foi chamado, então o item não falhou; o próximo dreno o reclama.

## [api/src/matches/sync.ts](../../api/src/matches/sync.ts)

Disputa de pênaltis implica empate. Se a subtração der placar desigual ou negativo, usa o empate não negativo mais plausível.

## [api/src/notifications/email.ts](../../api/src/notifications/email.ts)

**`RESEND_TIMEOUT_MS`**

Tempo máximo de um envio antes de abortar. Quem chama trata como erro de rede.

## [api/src/notifications/pauseReturnReminder.ts](../../api/src/notifications/pauseReturnReminder.ts)

**`PAUSE_RETURN_CANDIDATES_SQL`**

Competições com gap ≥ `PAUSE_GAP_DAYS` dias e primeiro jogo pós-gap na semana
BRT corrente. Só entram jogos com times definidos e sem adiamento: o calendário
confirmado no D1 define a semana; sem esse retorno, a consulta devolve vazio.

## [api/src/notifications/roundReminder.ts](../../api/src/notifications/roundReminder.ts)

**`UncertainResendError`**

Erro do Resend depois de ao menos uma falha passageira na mesma chamada.
A tentativa anterior pode ter sido aceita (timeout/5xx/rede); o status final
não autoriza fallback nem reenvio às cegas.

## [api/src/observability/aeSql.ts](../../api/src/observability/aeSql.ts)

**`AE_SQL_TIMEOUT_MS`**

Tempo máximo de uma consulta à SQL API antes de abortar.

## [api/src/observability/archiveQuery.ts](../../api/src/observability/archiveQuery.ts)

**`ARCHIVE_QUERY_MAX_BYTES`**

Orçamento de bytes do R2 por consulta. A leitura confere os bytes a cada
pedaço recebido e cancela o corpo no pedaço que passa do orçamento; aí o
resultado sai parcial.

## [api/src/observability/providerHttp.ts](../../api/src/observability/providerHttp.ts)

Telemetria por tentativa HTTP aos provedores de partidas (ESPN e
football-data.org). Cada `fetch` vira no máximo um `provider_http_attempt`,
inclusive o retry de 429/5xx. Layout posicional em `docs/observability.md`.

Volume: toda falha (4xx/5xx e erro de rede/timeout, status `0`) é emitida;
sucessos entram numa amostra de `HTTP_SUCCESS_SAMPLE_RATE`. Cada evento leva
o próprio peso (`double2`) para o painel estimar o total sem fixar a taxa:
1 para falha, `1 / taxa` para sucesso amostrado.

Cota: na football-data, `double3` e `double4` levam as requests restantes e
os segundos até o reset que a resposta informou (`-1` sem cabeçalho válido).
Resposta com cota zerada sai sempre, como uma falha.

Privacidade: só provedor, status, contexto, duração, cota e `competition_id`
(UUID interno). Nunca URL, query, slug, chave de API nem corpo da resposta.

## [api/src/observability/quotaUsage.ts](../../api/src/observability/quotaUsage.ts)

**`QUOTA_QUERY_TIMEOUT_MS`**

Tempo máximo da consulta GraphQL antes de abortar.

**`QUOTA_ALERT_THRESHOLDS`**

Faixas de alerta em % da cota, da maior para a menor.

## [api/src/observability/signupOrigin.ts](../../api/src/observability/signupOrigin.ts)

Origem do cadastro: regras compartilhadas entre o callback do OAuth e o painel
de métricas. Ver "Origem do cadastro" em docs/observability.md.

## [api/src/offline/mode.ts](../../api/src/offline/mode.ts)

**`OFFLINE_ALLOWED_HOSTS`**

Hosts que o modo offline ainda alcança: só o login com Google. O resto
(football-data, ESPN, Resend, Mailjet, Wikipedia, API da Cloudflare) é recusado.

## [api/src/providers/espn.ts](../../api/src/providers/espn.ts)

Corpo junto: a mensagem de um 429/5xx é o que diferencia rate limit de outage na hora de olhar o log do Actions.

## [api/src/security/requestBuckets.ts](../../api/src/security/requestBuckets.ts)

**`consumeWithinBudget`**

Com o orçamento esgotado o balde por minuto não é gravado: a recusa por orçamento só lê.

## [api/src/testing/d1BindLimit.ts](../../api/src/testing/d1BindLimit.ts)

**`D1_BINDS_PER_STATEMENT`**

Limite de parâmetros por instrução no D1 da Cloudflare, que o SQLite em
memória de `sqliteD1.ts` não impõe. O D1 real recusa consultas com mais de
100 binds com "too many SQL variables". Este wrapper rejeita a execução da
instrução que passar do teto. Só para testes.

## [api/src/wrangler-config.test.ts](../../api/src/wrangler-config.test.ts)

Os dois ambientes têm um deploy só em andamento: duas branches publicando na homologação se sobrescreveriam, e a dev nunca pode publicar na produção.

## [web/build/privacy.ts](../../web/build/privacy.ts)

Texto da página pública /privacidade, gerada no build como os guias
(renderPrivacy em build/guides.ts).

Cada afirmação aponta para um campo, evento ou serviço do código. Ao mudar o
que o Palpitae coleta, revise esta página e o campo `updated`.

Dado que dependa do operador entra como marcador "A CONFIRMAR", que o teste em
guides.test.ts barra antes da publicação.

## [web/src/components/GroupPicksTab/useGroupPicksTab.ts](../../web/src/components/GroupPicksTab/useGroupPicksTab.ts)

**`unrevealedStarts`**

Jogos da rodada que já começaram pelo relógio local e que a última resposta da API
ainda trata como abertos, com palpite de `locked` 0 ou com a lista de quem palpitou
neles. Os palpites dos outros membros só chegam numa nova busca. Cada jogo vem como
`id@start_time`, e um jogo remarcado conta de novo no horário novo.

## [web/src/components/PredictionsTab/ownPredictions.ts](../../web/src/components/PredictionsTab/ownPredictions.ts)

**`prefetched`**

Por cliente e por conta, para um pedido nunca chegar a outra sessão. Cada um é usado uma vez.

## [web/src/components/PredictionsTab/usePredictionsSave.ts](../../web/src/components/PredictionsTab/usePredictionsSave.ts)

**`isRefusal`**

Recusa é a resposta 4xx ao envio de um jogo só, e o jogo volta ao salvo. No
envio em lote, qualquer resposta não-ok mantém o valor digitado. Sessão
vencida, tempo esgotado e limite de envios deixam o mesmo palpite valer numa
nova tentativa, como falha de rede e 5xx.

## [web/src/components/ShareButtons/ShareButtons.tsx](../../web/src/components/ShareButtons/ShareButtons.tsx)

**`ShareClickContext`**

Contexto de clique que o botão reporta. Pode não ser um convite — a divisão
clique/convite está no comentário de `WhatsAppShareButton`.

## [web/src/components/ShareGroupModal/ShareGroupModal.tsx](../../web/src/components/ShareGroupModal/ShareGroupModal.tsx)

**`useShareCardPreview`**

Preview do cartão de resultado antes de postar. Renderiza o PNG no cliente e
oferece três saídas: compartilhar (share sheet nativo no mobile → WhatsApp,
Stories...), baixar a imagem, ou copiar o link do Palpitae. O link aponta pra
landing — o objetivo é divulgar e atrair gente nova, não convidar pro grupo
(que já encerrou).

## [web/src/lib/dashboardStatus.ts](../../web/src/lib/dashboardStatus.ts)

**`RoundName`**

Rótulo da rodada com a concordância que a API manda junto.

**`roundName`**

Rótulo e concordância, só quando os dois vêm da API. Rótulo sem concordância
(rodada desconhecida ou API antiga) fica fora do resumo.

## [web/src/lib/groupLink.ts](../../web/src/lib/groupLink.ts)

Link público do grupo para pedido de entrada.

Distinto do convite (`/convite/<código>`): usa `public_id` e não dá entrada
automática. Qualquer membro pode compartilhar; o dono aprova na aba Membros.

## [web/src/lib/groupMembers.ts](../../web/src/lib/groupMembers.ts)

**`parseGroupMembers`**

Lê `{ members }`. Lista ausente ou membro sem id, nome ou pontos devolve null.

## [web/src/lib/mataMataVectors.ts](../../web/src/lib/mataMataVectors.ts)

**`MataMataSide`**

Formato dos vetores de ouro do mata-mata em `test-vectors/mata-mata.json`.
O mesmo arquivo é lido pelo teste do web e pelo da API.

**`MataMataRole`**

Papel no confronto; `null` = fora do mata-mata (sem `tie_role` no payload).

## [web/src/lib/queryClient.ts](../../web/src/lib/queryClient.ts)

**`createAppQueryClient`**

Cliente da árvore do browser. O `App` limpa o cache na troca de sessão para não mostrar dados de outra conta.

## [web/src/lib/rounds.ts](../../web/src/lib/rounds.ts)

**`LEFTOVER_ROUND_AGE_DAYS`**

Espelha `LEFTOVER_ROUND_AGE_DAYS` de `api/src/matches/defaultRound.ts`: rodada
que ficou para trás é aquela em que a maioria dos jogos começou há mais de 7
dias. A API tira essa rodada do `default_round` mesmo com jogo futuro; o front
usa a mesma regra para avisar do jogo remarcado que ficou nela.

## [web/src/lib/standings.ts](../../web/src/lib/standings.ts)

**`FormEntry`**

Resultado de um jogo na forma recente do time, mais antigo → mais recente.

## [web/src/pages/DashboardPage/hooks/useStatusClock.ts](../../web/src/pages/DashboardPage/hooks/useStatusClock.ts)

**`REFRESH_DELAY_MIN_MS`**

Folga depois do horário: menor e maior. Espalha os painéis abertos no tempo.

**`REFRESH_RETRY_MS`**

Espera da segunda tentativa, quando a resposta ainda traz o horário passado.

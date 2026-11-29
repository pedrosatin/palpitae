# Parecer da ESPN sobre a Copa do Mundo Feminina (`fifa.wwc`)

## Objetivo

Registrar a coleta somente leitura do portão 1 para a Copa do Mundo Feminina na ESPN (`fifa.wwc`), no mesmo molde dos spikes de entrada das competições ESPN. Este documento não cadastra temporada, não altera `ESPN_PRIMARY_COMPETITIONS`, não promove competição e não cria adaptador novo.

## Método

Consulta ao vivo em 2026-11-29 (cerca de 09:07 UTC), sem autenticação, pelo endpoint público já usado pelo pipeline do Palpitae:

`GET https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard`

e a variante com `?dates=YYYYMMDD`. Chamadas serializadas com intervalo de cerca de 1,3 s. Nenhuma gravação em D1, sync ou produção.

## URLs e resultados da coleta

| URL | HTTP | Eventos | `leagues[0].season.year` |
| --- | --- | --- | --- |
| [scoreboard corrente](https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard) | 200 | 1 (final 2023) | 2023 |
| [dates=20270601](https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard?dates=20270601) | 200 | 0 | 2023 |
| [dates=20270624](https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard?dates=20270624) | 200 | 0 | 2023 |
| [dates=20270701](https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard?dates=20270701) | 200 | 0 | 2023 |
| [dates=20270708](https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard?dates=20270708) | 200 | 0 | 2023 |
| [dates=20270715](https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard?dates=20270715) | 200 | 0 | 2023 |
| [dates=20270724](https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard?dates=20270724) | 200 | 0 | 2023 |

Controle de sanidade do endpoint (temporada publicada anterior):

| URL | Eventos | Ano |
| --- | --- | --- |
| [dates=20230720](https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard?dates=20230720) | 3 | 2023 |
| [dates=20230820](https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard?dates=20230820) | 1 (final) | 2023 |

## Eventos observados

### Temporada 2027

Nenhum evento com `event.season.year = 2027` nas datas consultadas. Meta e calendário da liga seguem a edição de 2023 (`displayName` "2023 FIFA Women's World Cup", `calendarStartDate` / `calendarEndDate` de julho a setembro de 2023, fases Group, Rd of 16, Quarterfinals, Semifinals, 3rd-Place e Final).

### Único evento no scoreboard corrente (edição 2023)

| Campo | Valor |
| --- | --- |
| `events[].id` | `622586` |
| `events[].date` | `2023-08-20T10:00Z` |
| `events[].season.year` | 2023 |
| `events[].season.slug` | `final` |
| Mandante | Spain |
| Visitante | England |
| `competitions[0].leg` | ausente (jogo único) |

Esse evento não satisfaz o portão 1 de 2027. Serve só para mostrar que o slug `fifa.wwc` responde e que fases de copa (`final`, e no calendário `Group` / oitavas / quartas / semis) já aparecem no formato esperado de mata-mata.

## Portão 1

Critério em `docs/operations/temporadas-espn-2027.md`: ao menos um scoreboard com eventos `event.season.year = 2027`, dois times identificados, horário e fase conhecida em `ESPN_STAGE_MAP` / `resolveEspnStage`, e `leg` quando a fase exige.

**Veredito do portão 1: no-go.** Não há eventos 2027 publicados nas URLs consultadas em 2026-11-29.

## Pipeline atual sem trabalho extra

O sync ESPN de copas já mapeia `group-stage`, `round-of-16`, `quarterfinals`, `semifinals`, `third-place` / `3rd-place` e `final` / `finals`. Em tese, uma edição feminina que chegue com esses slugs e times definidos entraria no parser atual sem adaptador novo. Essa compatibilidade permanece uma hipótese porque falta um payload de 2027 que comprove fase, `leg`, tratamento de TBD e calendário.

**O pipeline atual não pode ser declarado suficiente com a evidência de hoje.** Falta o próprio feed 2027.

## Recomendação

Não abrir `fifa.wwc` agora. Portão 1 fechado e ausência de prova de que o parser atual cobre a edição 2027 sem trabalho extra. A promoção, a carga real e qualquer adaptador ficam fora desta fatia.

Data sugerida de rechecagem: **2027-03-01**, cerca de três meses antes da janela típica de junho e julho da Copa Feminina, com nova sonda em `fifa.wwc` por `dates=` na primeira fase anunciada pela FIFA ou ESPN. Se a coleta continuar vazia, remarcar; se aparecerem eventos 2027, repetir este parecer com amostra de times, horários, fase e `leg`.

## Relação com o lembrete de retorno da pausa

A falta de cobertura viável da Copa Feminina não bloqueia o lembrete de retorno da pausa das competições já no Palpitae. Esse aviso depende do calendário confirmado no D1 (gap ≥21 dias e primeiro jogo pós-gap na semana BRT), não da abertura de `fifa.wwc`.

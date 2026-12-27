# Controle de acesso e limites da API

## Grupos e palpites

O servidor exige participação em grupo ativo para consultar ou salvar palpites.
Excluir um grupo revoga o acesso aos seus dados, preservando os registros no banco.
A pontuação e o ranking do grupo também param: resultado novo ou corrigido depois da
exclusão não altera os pontos nem o ranking que ele tinha.
Somente o dono recebe o código de convite na resposta do detalhe do grupo.

O dono pode trocar o código de convite em `POST /groups/:id/invite/rotate` (botão
"Trocar código" na seção de convite do grupo). O código anterior deixa de funcionar
na hora; quem já é membro continua no grupo. Use quando o código ou o link vazar.

O edge guarda por até 5 minutos a resposta 200 do convite. Depois de "Trocar código" ou de
excluir o grupo, o código antigo ainda pode mostrar o grupo nesse intervalo, mas a entrada falha
com "Código de convite inválido".

Quem tem o link vê os dados do convite sem sessão em `GET /public/invites/:code`: nome do
grupo, campeonato, total de membros, regra de pontuação e primeiro nome do dono. A rota não
devolve ids, e-mails, demais membros, palpites nem limite de vagas. Código com formato inválido,
inexistente, de grupo excluído ou de campeonato em piloto responde o mesmo 404, e a rota usa a
quota de leitura por IP descrita abaixo. A página do convite só coloca alguém no grupo depois do
toque em "Entrar com Google e participar", registrado no `sessionStorage` da aba; abrir o link
sozinho nunca faz a entrada.

`GET /public/competitions` também responde sem sessão, com slug e nome das competições públicas
que não terminaram, as mesmas que o modal "Criar grupo" oferece a quem não tem acesso a piloto.
Competição em piloto não aparece. O workflow `landing-catalog.yml` usa essa lista para conferir o
catálogo da landing.

O limite de membros é verificado no próprio `INSERT` da entrada, então duas
entradas simultâneas não passam do limite.

Cada conta pode ter até 20 grupos ativos criados por ela e participar de até 50
grupos ativos, contando os que criou. Grupo excluído e participação removida não
contam. `POST /groups` e `POST /groups/join` conferem os tetos no próprio
`INSERT`, como o limite de membros, e respondem 409 com a mensagem que o modal
mostra. As constantes ficam em `api/src/groups/groupCaps.ts`. Os tetos limitam
quantos grupos uma conta põe na lista de `GET /groups`, nas escritas em lote e
no cron de pontuação.

Quando o dono remove um membro, o servidor registra o bloqueio em `group_bans` e
remove a participação na mesma transação. O convite antigo deixa de permitir a
reentrada dessa pessoa. O bloqueio vale somente para esse grupo; a conta e os
outros grupos continuam disponíveis. Sair voluntariamente permite entrar de novo
com um convite válido. A interface atual não oferece remoção de bloqueios.

Em grupos `hidden`, o usuário vê o próprio palpite enquanto ainda pode editá-lo.
Os palpites dos outros membros aparecem após o bloqueio da partida por horário ou
status `live`/`finished`. Registrar o próprio palpite não antecipa essa revelação.
Grupos `public` continuam mostrando os palpites a todos os membros em tempo real.
Nos dois modos, o feed do grupo mostra só palpites de quem ainda é membro; os de quem
saiu ou foi removido ficam no banco, mas saem do feed. `GET /predictions/user`, que o
ranking usa para abrir os palpites de um membro, responde 404 quando esse membro saiu
ou foi removido.

O palpite trava no horário do jogo. A coluna `matches.locked_at` (migração
`0016_match_locked_at.sql`) guarda o instante em que o sync viu o jogo iniciado pela
primeira vez: status de início do provider (`IN_PLAY`, `PAUSED`, `EXTRA_TIME`,
`PENALTY_SHOOTOUT`, `LIVE`, `SUSPENDED`, `FINISHED`, `AWARDED` na football-data) ou
status local `live`/`finished`. Não é o
horário em que a bola rolou, e a coluna nunca volta a ficar vazia. Com `locked_at`
preenchido, o palpite fica travado mesmo que o provider depois marque o jogo como
suspenso, adiado ou cancelado, ou mude o horário para mais tarde.

Horário vencido sozinho não grava `locked_at`. Se o sync vê um adiamento de um jogo
que não começou, mesmo depois do horário original, o palpite reabre até o novo
horário. Os palpites revelados entre o horário original e esse sync voltam a ficar
ocultos para os outros membros. O placar de um palpite vai de 0 a 99.

A escrita do palpite confere a trava no mesmo comando que grava. `PUT /predictions`,
`PUT /predictions/bulk`, `POST /predictions/import` e `POST /predictions/replicate`
usam `INSERT … SELECT … WHERE NOT lockedSql(…)` com o relógio do banco, então um
palpite não entra se o kickoff passou entre a leitura do handler e a gravação. Quando
a gravação altera zero linhas, o `PUT` único responde 422 e o `bulk` inclui o jogo em
`locked`.

## Sessões

O logout registra o hash SHA-256 da sessão em `revoked_sessions` até seu vencimento.
Uma cópia desse token passa a falhar tanto nas rotas autenticadas quanto em
`/auth/me`. Cada token tem uma única escrita aceita. `verifyJwt` exige cabeçalho,
payload e assinatura em base64url canônico, com o alfabeto `[A-Za-z0-9_-]`, sem `=` e
sem bits de sobra no último caractere. A mesma assinatura reescrita com `=` no
fim, `+` e `/` ou espaço é recusada, então o hash revogado cobre a sessão inteira.
Cada login novo recebe um identificador aleatório; sair de uma sessão
preserva as demais. A validade da sessão continua em 30 dias. A revogação também
vale para tokens emitidos antes do identificador de sessão. Dois desses tokens
antigos, emitidos no mesmo segundo para o mesmo usuário, são idênticos, então o
logout de um derruba o outro.

Em Configurações, o botão "Sair de todos os dispositivos" pede confirmação e chama
`POST /auth/logout-all`. A rota exige sessão válida (sem sessão, 401) e passa pela
mesma checagem de Origin das outras mutações (Origin de fora, 403). Ela grava o
instante atual, em segundos, em `users.sessions_valid_after` (migração
`0017_sessions_valid_after.sql`), apaga o cookie na resposta e registra o evento
`logout_all`. As passkeys da conta permanecem. A partir daí, todo token do usuário
com `iat` menor ou igual a esse valor é rejeitado, inclusive o da sessão que fez o
pedido; sessões de outros usuários não mudam. O `iat` tem resolução de segundos, então um login concluído no
mesmo segundo do pedido também cai e precisa ser refeito. Se a gravação falhar, a
rota responde 503, mantém o cookie para o usuário tentar de novo e registra
`security_storage_error` com origem `logout_all`; a tela mostra o erro e o usuário
continua logado.

Cada requisição faz uma consulta ao D1 para validar a sessão: o mesmo `SELECT` lê a
revogação em `revoked_sessions`, a conta e o corte em `users.sessions_valid_after`.
Token de conta apagada recebe 401 nas rotas autenticadas, e `/auth/me` responde
como sessão ausente. O e-mail usado nas permissões (admin, piloto) é o gravado na
conta nessa leitura, não o do token, então uma troca de e-mail vale também para
sessões abertas antes dela. O
limitador verifica o cookie e guarda o resultado no contexto, e o `requireAuth` e o
`/auth/me` o reaproveitam. Se o D1 não responder nessa consulta, rotas autenticadas
e `/auth/me` respondem 503. No logout, o cookie é apagado na resposta mesmo quando a
revogação falha; nesse caso a resposta é 503 e a falha vai para o evento
`security_storage_error`.

### Escopo do cookie

O callback do OAuth em `api.palpitae.com.br` grava o cookie `session` com
`Domain=.palpitae.com.br`, `HttpOnly`, `Secure` e `SameSite=Lax`, e os cookies
temporários do OAuth (`oauth_*`) saem com o mesmo `Domain`. Dois hosts leem o
cookie:

- `palpitae.com.br`: o front chama a API por `/api/*` (`VITE_API_URL=/api`), e o
  proxy do Pages repassa o header `Cookie` para a API.
- `api.palpitae.com.br`: recebe o início e o callback do OAuth (`VITE_AUTH_URL`) e
  todo pedido repassado pelo proxy.

Hosts fora de `palpitae.com.br` não recebem o cookie: as previews
`*.palpitae-web.pages.dev` ficam em outro domínio registrável. O endereço
`workers.dev` da API estava no mesmo caso, e o `wrangler.toml` agora o mantém
desligado, como descreve a seção
[Proteção de borda](#proteção-de-borda-cloudflare-rate-limiting). Em 12/11/2026, dos nomes consultados, só `palpitae.com.br` e
`api.palpitae.com.br` resolviam no DNS, e não há registro wildcard; `www`, `staging` e `app` não existiam. A visão de produto prevê um app por
competição em subdomínio (`brasileirao.palpitae.com.br`), e esses hosts também
receberiam o cookie.

O `Domain` fica como está. Um cookie gravado por `api.palpitae.com.br` só pode
valer para esse host ou para `.palpitae.com.br` inteiro, e o front precisa dele em
`palpitae.com.br`. Restringir o cookie a `palpitae.com.br` (sem `Domain`) exigiria mover o callback do OAuth para
`palpitae.com.br/api` (URI de redirecionamento nova no Google) e, para não deslogar
quem já entrou, aceitar por até 30 dias dois cookies `session` de escopos
diferentes no mesmo pedido. Antes de criar um subdomínio que sirva conteúdo de
terceiros ou rode código fora deste repositório, reavalie essa decisão: o host
novo receberia o cookie de sessão de todo usuário logado. Um registro DNS que
aponte para serviço desativado (CNAME órfão) tem o mesmo efeito.

A homologação (`homolog.palpitae.com.br` e `api.homolog.palpitae.com.br`) é um
desses hosts: o navegador manda a ela o `session` da produção. Ela roda código
deste repositório, ignora esse cookie e usa os seus com o prefixo `homolog_`, no
domínio `.homolog.palpitae.com.br`, que a produção não recebe. O `JWT_SECRET` é
outro, então uma sessão de um ambiente não vale no outro. Ao desativar a
homologação, apague o Worker, o projeto Pages e os dois registros DNS juntos,
para não deixar CNAME órfão. Ver [docs/operations/homologacao.md](operations/homologacao.md).

O login grava também `has_session=1` com o mesmo escopo e prazo da sessão.
O JavaScript pode ler esse marcador. A API só aceita o cookie `session` como
credencial e apaga os dois no logout local ou global. Com o proxy `/api`, o
site dispensa a consulta inicial a `/auth/me` quando faltam os três sinais de
sessão — marcador, sessão conhecida no dispositivo e tentativa de login na aba.
Os dois últimos preservam o acesso durante a transição de sessões antigas.
Com uma URL absoluta de API, o site consulta a sessão mesmo sem marcador,
pois o cookie pode ficar restrito ao host da API.

### Login com Google One Tap

`GET /auth/google/one-tap` devolve o client ID e um nonce aleatório com
`Cache-Control: no-store`. O cookie `onetap_nonce` usa os mesmos atributos dos
cookies temporários do OAuth e expira em 300 segundos.

`POST /auth/google/one-tap` exige `Origin` igual a `FRONTEND_URL`. O proxy
`/api` repassa o cabeçalho original. Para uma tentativa válida no formato
esperado, a API lê e apaga o cookie do nonce, confere o ID token do Google
com o mesmo verificador do OAuth e cria a sessão pelo `sub` do Google. Os
dois endpoints usam o bucket de limite `oauth`, junto com o fluxo por redirect.

### Passkeys (WebAuthn)

Quem já tem sessão aberta via Google cadastra até 10 passkeys em
`POST /auth/passkeys/register/*`. Sessão com `amr=passkey` recebe
`403 passkey_reauth_required` nesses endpoints (tokens antigos sem `amr` contam
como Google). O login público usa `POST /auth/passkeys/login/options` e
`POST /auth/passkeys/login/verify`. Os POSTs exigem `Origin` igual a
`FRONTEND_URL`. O desafio fica na tabela `webauthn_challenges` (uso único,
300 s); o cookie HttpOnly leva só o id (`passkey_register` ou `passkey_login`)
e some no verify. `userVerification` é obrigatório. No login, `userHandle` tem
de bater com o handle do dono da credencial. O RP ID é o host de
`FRONTEND_URL` e a origem esperada é o próprio `FRONTEND_URL`.
`allowCredentials` no login sai vazio para o Immediate UI mode do Chrome. Os
endpoints de login usam o bucket `oauth`. `POST /auth/logout-all` corta sessões
e não apaga passkeys.

### Admin amarrado ao `sub` do Google

`ADMIN_EMAIL` define quem é admin: métricas, radar, sync manual de partidas,
promoção de competição e acesso do admin a competições em piloto, inclusive no
e-mail de lembrete. Sem `ADMIN_GOOGLE_SUB`, só o e-mail identifica a conta, então um
e-mail reciclado que passe a ser de outra pessoa herdaria o papel.

`ADMIN_GOOGLE_SUB` fecha essa brecha. Com a variável definida, a conta só é admin
se o e-mail for o `ADMIN_EMAIL` e o `users.provider_id` dela for esse valor, com
`users.provider = 'google'`, já que o `provider_id` de outro provedor não é um `sub`
do Google. Quem tem o e-mail certo e outro `sub` recebe 403 nas rotas de admin e
perde o acesso do admin ao piloto. Sem a variável, ou com ela vazia, vale só o
e-mail, como antes. O e-mail continua sem diferenciar caixa, e espaços ou quebra de
linha nas pontas do `ADMIN_EMAIL` e do `ADMIN_GOOGLE_SUB` são ignorados. As rotas
usam `isAdminUser` e `hasPilotAccess` sobre a identidade que `verifySession` lê na
mesma consulta que valida a sessão. O lembrete diário, que não passa por sessão, usa
`hasPilotAccess` com `provider` e `provider_id` trazidos na consulta de jogos pendentes.

O `sub` é um identificador estável da conta Google. Ele não autentica ninguém, porém
identifica o admin e por isso fica fora de arquivos versionados. Para descobrir o
valor sem expô-lo, rode no D1 remoto uma consulta de leitura e copie o resultado
direto para o prompt do segredo:

```bash
cd api
npx wrangler d1 execute palpitae --remote --config ./wrangler.toml \
  --command "SELECT provider_id FROM users WHERE lower(email) = lower('<ADMIN_EMAIL>') AND provider = 'google'"
npx wrangler secret put ADMIN_GOOGLE_SUB --config ./wrangler.toml
```

O comando de `secret put` pede o valor no prompt, então ele não vai para arquivo nem
para o histórico do shell. Não cole o `<SUB>` em issue, PR, commit ou log. Se a
consulta não devolver linha, a conta admin ainda não entrou por Google e o `sub`
aparece depois do primeiro login. Para desligar a amarração, apague o segredo com
`npx wrangler secret delete ADMIN_GOOGLE_SUB --config ./wrangler.toml`.

## Content-Security-Policy do site

O `web/public/_headers` envia `Content-Security-Policy` e os demais cabeçalhos de
segurança em todos os assets do Pages. A Function de convite
(`web/functions/convite/[code].ts`) reescreve o HTML que `ASSETS.fetch` devolve, e
esse shell já traz os cabeçalhos do `_headers`. Para não depender disso, a Function
fixa os mesmos valores a partir de `web/functions/_securityHeaders.ts` em toda
resposta, inclusive 404, redirect e erro do asset. O teste
`web/tests/functions/conviteHeaders.test.ts` lê a regra `/*` do `_headers` e exige
cada valor nessas respostas. Mudar a política pede atualizar os dois arquivos. O
navegador bloqueia o que a política não libera e registra a violação no console. A
política não tem endpoint de relatório.

A política passou de Report-Only para enforcing depois de uma navegação logada sem
nenhuma violação: home, três grupos (abas Palpitar, Tabela, Ranking e rodada),
configurações, convite e páginas de admin. Os 68 escudos em `teams.logo_url`
vinham de `crests.football-data.org`, já liberado em `img-src`. As competições
sincronizadas pela ESPN (Copa do Brasil, Libertadores, Sul-Americana) gravam
escudos de `a.espncdn.com`, que também precisa estar em `img-src`.

| Diretiva | Fontes | De onde vêm |
|---|---|---|
| `script-src` | `'self'`, hashes inline, `https://static.cloudflareinsights.com`, `https://www.googletagmanager.com`, `https://accounts.google.com/gsi/client` | bundle do Vite, scripts inline do `index.html` e do GA nos guias (`build/analytics.ts`), beacon do Cloudflare Web Analytics injetado na borda, `gtag.js` e Google One Tap |
| `style-src` | `'self'`, hashes inline, `https://accounts.google.com/gsi/style` | CSS do bundle, estilos inline do `index.html`, dos guias e do 404, e Google One Tap |
| `img-src` | `'self'`, `data:`, `blob:`, `https://crests.football-data.org`, `https://a.espncdn.com`, `https://*.googleusercontent.com`, `https://*.google-analytics.com`, `https://*.googletagmanager.com` | ícones locais; SVG em `data:` no CSS; prévia do cartão de compartilhamento (`URL.createObjectURL`); escudos dos times (`teams.logo_url`, vindo da football-data.org ou da ESPN); foto do perfil Google; pixels do GA4 |
| `connect-src` | `'self'`, `https://tbbc.app`, `https://cloudflareinsights.com`, `https://*.google-analytics.com`, `https://*.analytics.google.com`, `https://*.googletagmanager.com`, `https://accounts.google.com/gsi/` | API pelo proxy `/api` na mesma origem, feedback opcional pela API da TBBC sem credenciais, Cloudflare Web Analytics, GA4 e Google One Tap |
| `font-src`, `manifest-src` | `'self'` | o site usa fontes do sistema; `site.webmanifest` |
| `frame-src` | `https://accounts.google.com/gsi/` | iframe do Google One Tap |
| `worker-src`, `object-src` | `'none'` | o site dispensa workers e plugins |
| `base-uri` | `'self'` |  |
| `form-action` | `'self'` | os formulários são tratados em JS; o login Google é navegação por link para `api.palpitae.com.br/auth/google`, que `form-action` não cobre |
| `frame-ancestors` | `'none'` | impede o site em iframe; o `X-Frame-Options: DENY` continua como reforço para navegadores antigos |

O front não chama `https://api.palpitae.com.br` por `fetch`: em produção
`VITE_API_URL` é `/api`. O `preconnect` para esse host no `index.html` não depende de
`connect-src`. Os blocos `application/ld+json` não executam e ficam fora de
`script-src`.

Os scripts inline são estáticos (a landing é pré-renderizada no build, sem SSR por
requisição), então a política usa hash sha256 e não precisa de nonce nem de
`'unsafe-inline'`. O 404 trocou o atributo `style` por uma classe para o
`style-src` também dispensar `'unsafe-inline'`. Estilos aplicados pelo React em
runtime usam o CSSOM e não são afetados pela CSP.

`npm run csp:verify` (`web/scripts/csp-verify.mjs`) roda no workflow do web, na PR e
depois do build, antes do `wrangler pages deploy`. Ele falha quando um script
ou `<style>` inline do `dist/` não tem hash na política, quando um `<script src>` ou
um script injetado por código aponta para origem fora de `script-src`, quando o HTML
tem atributo `style` ou handler `on…`, quando faltam `object-src 'none'`,
`base-uri 'self'` ou `frame-ancestors 'none'`, ou quando `script-src` libera
`'unsafe-eval'` ou `'unsafe-inline'`. A mensagem de erro traz o hash certo. Mudar
um script inline do `index.html`, o script do GA dos guias, o `VITE_GA_MEASUREMENT_ID`
ou o CSS inline exige atualizar o hash no `_headers`.

Se algo deixar de carregar depois de uma mudança, procure no console a mensagem
"Content Security Policy" com a diretiva violada e ajuste a origem no `_headers`.
Para testar uma mudança arriscada sem bloquear, troque temporariamente o nome do
header para `Content-Security-Policy-Report-Only`; o `csp:verify` aceita os dois
nomes. O consent mode do GA pode chamar `www.google.com` e `*.g.doubleclick.net`,
que não estão na política: se isso aparecer, só as medições do GA são afetadas.
4. Acompanhe o console e o Web Analytics nos primeiros dias; para voltar atrás,
   basta reverter o nome do header.

## Consumo de recursos

O limite do body é 64 KiB, aplicado antes da leitura do JSON. O endpoint bulk aceita
até 100 palpites por requisição. As quotas usam uma janela fixa de 60 segundos:

| Categoria | Por usuário, IP ou Worker de terceiro | Balde compartilhado do front (sem segredo) |
|---|---|---|
| Início e callback de OAuth, GET e POST do One Tap, login com passkey | 30 | 300 |
| Leituras | 300 | 3000 |
| Escritas | 60 | 600 |
| Revogação com sessão válida | 10 por token | Não se aplica |

A identidade de cada requisição é uma só:

- Sessão válida nas demais rotas usa o contador do usuário `user:<id>`.
- `POST /auth/logout` e `POST /auth/logout-all` com sessão válida compartilham
  a categoria `revocation`, com 10 tentativas por minuto por hash SHA-256 do
  token apresentado. A chave do contador passa pelo HMAC como as demais.
  O token cru fica fora das chaves e dos logs. O saldo de revogação independe
  das escritas da conta e dos outros tokens dela. A comparação de caminho é
  exata, com distinção de maiúsculas e sem barra final. Sem sessão válida,
  essas rotas usam o balde anônimo de escrita descrito abaixo.
- Sem sessão, vinda do proxy do Pages (ou da Function de preview de convite) com o
  segredo correto: o IP do visitante repassado em `X-Palpitae-Client-IP`.
- Sem sessão, vinda de um Worker sem o segredo correto (header `CF-Worker` ou
  `CF-Connecting-IP` igual ao endereço de saída dos Workers): dois baldes separados,
  um para o próprio front (`proxy:anonymous:frontend`, com o teto compartilhado da
  última coluna) e outro para qualquer Worker de terceiro (`proxy:anonymous:worker`,
  com o teto comum de 300/60/30 por minuto). O balde do front reconhece o
  `CF-Worker` igual ao host do `FRONTEND_URL`, a um domínio pai dele ou ao
  `FRONTEND_WORKER_ZONE`. O valor dessa variável é `palpitae-web.pages.dev`, que a
  Cloudflare preenche no proxy do Pages. Por isso, sem o segredo, o front fica no
  próprio balde e um Worker de terceiros não esgota a quota dele. A comparação com o
  `FRONTEND_WORKER_ZONE` é exata. `pages.dev` e outros projetos do Pages não casam.
  O balde do front separa o site dos Workers de terceiros, mas não limita um
  visitante que chama o próprio proxy sem o segredo válido, nem os deploys de
  preview do projeto, cujo `CF-Worker` não foi conferido. Por isso o segredo
  continua necessário. Atualize o `FRONTEND_WORKER_ZONE` em `api/wrangler.toml`
  antes ou junto de renomear o projeto Pages. Se o projeto for apagado ou renomeado,
  o nome `palpitae-web.pages.dev` fica livre para outra conta.
- Sem sessão, acesso direto à API: `CF-Connecting-IP`. Requisições locais sem esse
  header compartilham um contador de desenvolvimento.

Endereços IPv6 contam pelo prefixo /64 (`2001:db8:1:2::/64`), porque um cliente
costuma controlar o /64 inteiro. IPv4-mapped (`::ffff:a.b.c.d`) conta como o IPv4.

O IP não serve para usuários logados porque o front em produção chama a API pelo
proxy `/api` (Pages Function em `web/functions/api/[[path]].ts`). Esse `fetch` é um
subrequest de Worker para outra zona, e nesse caso a Cloudflare preenche
`CF-Connecting-IP` com o endereço de saída dos Workers (`2a06:98c0:3600::103`),
igual para todos os visitantes
([documentação](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip-in-worker-subrequests)).

Um cliente que chama `api.palpitae.com.br` não consegue forjar a origem de Worker. Em 12/11/2026, pedidos diretos a
`api.palpitae.com.br` com `CF-Worker: attacker.example` ou
`CF-Worker: palpitae.com.br` chegaram ao Worker sem o header (conferido com
`wrangler tail --config ./wrangler.toml`), e o mesmo header enviado ao proxy chegou como
`palpitae-web.pages.dev`, valor preenchido pela Cloudflare. Um pedido direto com
`CF-Connecting-IP` forjado recebeu 403 na borda e não chegou ao Worker. Por isso o
balde compartilhado continua aceitando `CF-Worker` ou o IP de saída dos Workers
como prova de origem. Se a Cloudflare mudar esse tratamento, refaça o teste antes
de confiar nos dois headers.

O contador usa um upsert atômico no D1, compartilhado entre instâncias do Worker.
Requisições aceitas gravam uma linha; quando o balde da janela já está cheio, o
`WHERE` do upsert impede a escrita e a requisição recusada só lê a linha. Assim um
cliente insistente recebendo 429 não gera escrita no D1. As chaves dos contadores são HMAC-SHA256 da
identidade com `JWT_SECRET`. `/health` e preflight OPTIONS ficam fora das quotas.
Uma janela fixa permite rajadas em lados opostos da sua virada.

Ao exceder a quota, a API responde 429 com `Retry-After`. Se o contador falhar
(D1 indisponível), leituras GET/HEAD seguem sem contagem e escritas e OAuth
respondem 503. As duas situações registram `security_storage_error`.

Cada usuário com sessão válida também tem um orçamento diário de linhas do D1, de
250 mil lidas e 5 mil escritas, que vira à 00:00 UTC (ADR-022). O limitador soma o
`rows_read` e o `rows_written` que o D1 informa nas consultas da sessão e do
handler e guarda o total em `request_limits`. As consultas do próprio limitador
ficam fora da medição, e a linha de escrita só é gravada quando a requisição
escreveu. A conta de administrador (`isAdminUser`) não tem orçamento diário nem é
somada, e segue sujeita ao limite por minuto. Nas demais contas, cada requisição
que lê ou não escreve soma um custo fixo de 200 unidades ao balde diário de
leitura (`rows_read + 200`): como cada leitura grava 4 linhas no D1 (2 do contador
por minuto e 2 do balde diário), o corte vem em no máximo 1.250 leituras por dia
(5 mil linhas gravadas, os 5% da cota), sem gastar o orçamento de escrita. Uma
requisição que escreve `w` linhas cobra `w + 4` do orçamento de escrita. Com o
orçamento esgotado, a API responde 429 com `Retry-After` até a virada, antes do
balde por minuto, sem gravar no D1.

Requisições sem sessão válida também têm orçamento diário de escrita no D1 por
identidade (sem balde global único), separado entre tráfego comum e rotas de
login (`oauth`: `/auth/google*`, `/auth/callback*`, `/auth/passkeys/login*`) para
que leituras anônimas numa rede compartilhada não bloqueiem a entrada dos demais:
2 mil linhas escritas por dia em leituras/escritas comuns (`D1_DAILY_ROWS_WRITTEN_PER_ANON`,
500 leituras/dia, 2% da cota) e 1,5 mil linhas por dia em `oauth`
(`D1_DAILY_ROWS_WRITTEN_PER_ANON_OAUTH`, ~100 logins completos/dia, 1,5% da cota)
por IP (ou prefixo `/64` em IPv6) e para `proxy:anonymous:worker` — no máximo
3,5% da cota somando os dois baldes. O balde de contingência do próprio proxy sem
segredo (`proxy:anonymous:frontend`) recebe 10 mil linhas/dia no comum e 7,5 mil
em `oauth`. Cada requisição anônima aceita soma 4 linhas do limitador (2 do balde
por minuto e 2 do balde diário) mais as linhas gravadas pela rota. Com o orçamento
esgotado, a API responde 429 com `Retry-After` até a virada sem gravar no D1. Nas escritas em lote de `POST /predictions/replicate`,
`POST /predictions/import` e `PUT /predictions/bulk`, o handler confere o número
de instruções planejadas contra o saldo restante de escrita antes do `db.batch`
e recusa com 429 sem gravar nada quando o lote ultrapassa o saldo. A conta é de 1
unidade por instrução, e uma instrução que insere uma linha nova grava até 4
linhas com os índices, então um lote aceito pode gravar até cerca de 4 vezes o
saldo restante. O desconto final segue vindo do `rows_written` real medido após
o handler. O `import` aceita no máximo 1.000 instruções planejadas por requisição,
como o `replicate`, e o `bulk` segue limitado a 100 palpites. Logout e
logout-all ficam fora dessa recusa. `D1_DAILY_ROWS_READ_PER_USER` e
`D1_DAILY_ROWS_WRITTEN_PER_USER` substituem os padrões. A decisão de ficar no
Workers Free, o risco aceito e o gatilho para migrar ao Paid estão no
[ADR-022](architecture/decisions.md).

Mutações com cabeçalho Origin aceitam somente o frontend (`FRONTEND_URL`) e a
origem da API. Previews do Pages (`*.pages.dev`) recebem 403 em mutações. Clientes
de servidor sem Origin continuam permitidos conforme autenticação da rota. O link
de unsubscribe exige seu token HMAC próprio.

Toda resposta da API sai com `Cache-Control: private, no-store`, salvo quando a
rota define o próprio cabeçalho. O middleware `defaultCacheControl`,
em `api/src/security/cacheControl.ts`, roda por fora dos demais e só preenche o
cabeçalho ausente, cobrindo também 401, 404, 413, 429 e 500 emitidos pelos
middlewares anteriores ou pelos handlers de erro. Nenhum cache, do navegador ou de uma regra futura
da Cloudflare, guarda dado de conta. As exceções são `GET /matches`, que responde
`private, max-age=60` ao navegador, e `/public/*`, que mantém o cache público de
cada rota. O proxy do Pages devolve o cabeçalho da API sem alterar.

`GET /matches` consulta somente dados locais e usa chave de cache composta por
competição, versão monotônica dos jogos, rodada e status, conforme ADR-025.
Parâmetros desconhecidos não criam novas entradas.
Atualizações externas dependem dos crons e do sync manual autenticado como admin.
O poller busca resultados na janela ativa (115 a 200 minutos após o início) e, como
resgate, de jogos iniciados há até 24 horas que ainda não estão finalizados ou que
terminaram sem pontuação. Jogos adiados ficam fora do resgate. Depois das 24 horas
(200 minutos, no adiado), a varredura de atrasados consulta a cada 3 horas, uma
rodada por vez, os jogos sem resultado e os adiados de até 7 dias, e só em execução
sem jogo na janela ativa ou no resgate. Depois de 7 dias, um jogo sem resultado só
volta a ser atualizado pela descoberta diária ou pelo sync manual. Competição nova
sem jogos recebe os jogos no próximo cron de descoberta (06:15 UTC).

O [Workers Cache](https://developers.cloudflare.com/workers/cache/) da Cloudflare
(#65) responde antes de executar o Worker. Um acerto ainda conta como requisição.
Mantemos o cache de jogos dentro do Worker para verificar a sessão e consultar
a versão dos jogos antes de reutilizar uma resposta. Os GETs de `/public/*`
já permitem cache compartilhado, mas um acerto antes do Worker pularia o
limitador `requestLimits`. Antes de ativar esse recurso, medir o custo dessas
leituras públicas e decidir onde aplicar o limite.

A pontuação do poller cabe nas 50 chamadas por invocação do plano Free (ADR-024).
Ela grava o progresso por jogo, uma competição por vez, e para quando acabam as
chamadas do tick. A competição com muitos palpites termina nos ticks seguintes e não
impede a pontuação das outras. Jogo encerrado que passa mais de um ciclo sem
pontuação gera o evento `match_unscored`, listado em `/admin/metricas`.

## Proteção de borda (Cloudflare Rate Limiting)

O limitador da API roda depois que a requisição chega ao Worker e ainda faz uma
leitura no D1 por requisição recusada. Para cortar rajadas antes disso, configure
uma regra de Rate Limiting na zona `palpitae.com.br`. A zona está no plano Free,
que permite uma regra só. A expressão aceita apenas os campos de caminho (Path) e
Verified Bot. A contagem é por IP, e o período e o bloqueio duram 10 segundos
([documentação](https://developers.cloudflare.com/waf/rate-limiting-rules/)).
O campo `http.host` não está disponível nesse plano.

1. No painel da Cloudflare, abra a zona `palpitae.com.br` e vá em
   **Security > WAF > Rate limiting rules > Create rule**.
2. Nome: `api-proxy-por-ip`. Em **If incoming requests match**, use a expressão
   `starts_with(http.request.uri.path, "/api/")`.
3. Em **With the same characteristics**, fica **IP** (única opção no plano).
4. Em **When rate exceeds**: 100 requisições a cada 10 segundos.
5. **Then take action**: **Block**, por 10 segundos.
6. Salve com **Deploy** e acompanhe em **Security > Events** por alguns dias. Se
   aparecer bloqueio de tráfego legítimo, aumente o teto.

A expressão só casa com o proxy do front (`palpitae.com.br/api/*`), onde o IP
contado é o do visitante. As rotas do host `api.palpitae.com.br` não começam com
`/api/`, porque o proxy remove o prefixo, então os subrequests do proxy, que chegam
à API com o IP de saída da Cloudflare, não entram na mesma contagem.

A regra não pode ir para `api.palpitae.com.br/*`. O proxy do Pages chama esse host
com o IP de saída dos Workers, igual para todos os visitantes, e uma contagem por IP
ali limitaria o site inteiro em bloco, como um único cliente. Por isso a regra mira
o caminho `/api/*` do host do front, onde a Cloudflare ainda enxerga o IP de cada
visitante.

### Estado da borda

Leitura de 13/11/2026, feita no painel e na API da Cloudflare sem alterar nada.

- A zona `palpitae.com.br` está no plano Free, com 0 de 5 regras custom e 0 de 1
  regra de rate limit. A regra descrita acima ainda não existe, e a criação
  depende do operador, nos [Passos do operador](#passos-do-operador).
- O Worker `palpitae-api` tinha o `workers.dev` e as previews por versão ligados, e
  o domínio personalizado `api.palpitae.com.br` ligado ao Worker pelo painel. O
  `api/wrangler.toml` declara agora `workers_dev = false` e `preview_urls = false`,
  e um teste em `api/src/wrangler-config.test.ts` confere as duas chaves. O
  `deploy-api.yml` aplica o valor no deploy seguinte. O arquivo não declara `routes`
  nem `custom_domain`, e o deploy do wrangler só publica domínios e rotas que a
  configuração lista. No wrangler 4.136.3 do lockfile, o vínculo do painel fica
  como está, e o `workers_dev` ausente valia como ligado justamente por faltar
  `routes`. Declarar o domínio no arquivo fica como decisão separada, a conferir
  contra a conta antes do primeiro deploy que incluir essa chave.
- Nada no repositório usa o endereço `workers.dev`. O front e as Functions chamam
  `api.palpitae.com.br` em `web/functions/api/[[path]].ts`, `web/.env.production`
  e `web/functions/convite/[code].ts`. No `wrangler.toml`, `BASE_URL` e
  `FRONTEND_URL` apontam para os hosts próprios.

### Risco aceito do host da API

Com o `workers.dev` fechado, a API responde por um único host público. Esse host
continua sem regra de borda. O limitador do código, descrito em
[Consumo de recursos](#consumo-de-recursos), é a única barreira de quem chama
`api.palpitae.com.br` direto. Um flood anônimo vindo de muitos IPs passa pela
regra da zona, porque ela não casa com esse host. Cada requisição conta nas 100 mil
diárias do Workers Free, inclusive as que o limitador recusa com 429. O plano Free
não separa o proxy do Pages de um atacante nesse host, pelo motivo exposto antes.
O operador aceitou esse risco em 13/11/2026, com o gatilho para migrar ao Workers
Paid registrado no [ADR-022](architecture/decisions.md).

### Passos do operador

1. Criar a regra de rate limit da zona pelos passos acima, com a expressão
   `starts_with(http.request.uri.path, "/api/")`, contagem por IP e nenhuma
   condição sobre o host da API. Esta é a única regra gratuita da zona.
2. Fazer o merge em `main` e esperar o `deploy-api.yml` terminar.
3. Ler o subdomínio do Worker. O resultado esperado traz `enabled` e
   `previews_enabled` em `false`.

   ```bash
   curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
     "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts/palpitae-api/subdomain"
   ```

   O painel mostra o mesmo em **Workers & Pages > palpitae-api > Settings > Domains &
   Routes**, com o `workers.dev` desativado.
4. Conferir que `https://api.palpitae.com.br/health` responde 200 e que o domínio
   personalizado continua listado em **Domains & Routes**.
5. Conferir em **Security > Security rules** da zona que o contador de regras de
   rate limit marca 1 de 1.
6. Acompanhar **Security > Events** por alguns dias. Bloqueio de tráfego legítimo
   pede um teto maior na regra.

Se o `workers.dev` seguir ligado depois do deploy, olhe a execução do
`deploy-api.yml` antes de desligar à mão no painel.

Para barrar subrequests de Workers de outras contas, uma regra de WAF Custom com
`(cf.worker.upstream_zone ne "" and cf.worker.upstream_zone ne "palpitae-web.pages.dev")`
e ação **Block** resolveria na borda, mas a disponibilidade desse campo no plano
Free não foi confirmada. Confira no painel antes de contar com ela. O valor que o
campo assume para o proxy do Pages também não foi conferido. Se ele não for
`palpitae-web.pages.dev`, a regra bloqueia todo o `/api/*` do site. Rode a regra
primeiro com ação Log, ou equivalente, e confira em Security > Events antes de
trocar para Block.

## Segredo do proxy

`PROXY_SHARED_SECRET` precisa ter o mesmo valor no Worker da API e no projeto do
Pages. O proxy remove `X-Palpitae-Client-IP`, `X-Palpitae-Proxy-Secret` e
`X-Palpitae-Invite-Open` vindos do visitante e, com o segredo configurado, envia os
dois primeiros com o `CF-Connecting-IP` que recebeu. A API compara o segredo em tempo constante e ignora o IP repassado quando
ele não confere.

Para configurar, gere um valor aleatório (por exemplo `openssl rand -hex 32`) e:

```bash
# Worker da API
cd api && npx wrangler secret put PROXY_SHARED_SECRET --config ./wrangler.toml
# Pages (ou Settings > Variables and Secrets no painel, como secret de produção)
npx wrangler pages secret put PROXY_SHARED_SECRET --project-name palpitae-web
```

Com o segredo configurado, o proxy de `/api/*` e a Function de preview de convite
(`/convite/:code`) repassam o IP do visitante, e esse tráfego sai do balde anônimo
compartilhado: cada visitante conta no próprio IP. Configurar o
`PROXY_SHARED_SECRET` encerra o compartilhamento do balde pelo front; o balde
compartilhado fica só para Workers sem o segredo.

A Function de convite também usa o segredo para `POST /public/invite-opens`, que conta
as aberturas do funil. A rota responde 403 sem o segredo correto, inclusive quando o
Worker não tem o segredo configurado. Como o proxy injeta o segredo em todo `/api/*`,
a rota também exige `X-Palpitae-Invite-Open`, que só a Function envia e o proxy remove
de qualquer pedido. Assim ninguém de fora infla a contagem. Sem o segredo nos dois lados
as aberturas não são registradas. A entrada no grupo segue igual.

O Pages só passa a enviar o segredo após um novo deploy. Sem o segredo, ou com
valores diferentes, usuários logados continuam com o limite por usuário e o
tráfego anônimo que passa pelo proxy divide o balde compartilhado. Para trocar o
valor sem 429 em massa, atualize os dois lados em sequência; durante a troca o
tráfego anônimo cai no balde compartilhado.

## Rotação de segredos

Dois segredos do Worker da API assinam tokens e são rotacionados de formas diferentes.

`JWT_SECRET` assina o cookie de sessão e as chaves dos contadores de rate limit.
Trocar o valor encerra todas as sessões (cada pessoa precisa entrar de novo) e
recomeça os contadores da janela atual.

`UNSUBSCRIBE_SECRET` assina o link de descadastro dos e-mails. O link não expira, e
trocar este segredo invalida o link de todo e-mail já enviado com ele. Só troque
este segredo se ele vazar. A API aceita um link assinado com o `UNSUBSCRIBE_SECRET`
ou com o `JWT_SECRET` atual. Sem `UNSUBSCRIBE_SECRET`, os links novos saem
assinados com o `JWT_SECRET`, e uma rotação do `JWT_SECRET` invalida todos eles.

Para configurar o `UNSUBSCRIBE_SECRET` (uma vez):

- Se você tem o valor atual do `JWT_SECRET` e ele não vazou, use o mesmo valor. Os
  links já enviados continuam válidos depois de uma rotação planejada do
  `JWT_SECRET`. Se um dia o `JWT_SECRET` vazar, o `UNSUBSCRIBE_SECRET` vazou junto
  e precisa ser trocado também (passo 2 abaixo).
- Se não tem o valor (o painel não mostra secrets) ou se ele vazou, gere um novo
  com `openssl rand -hex 32`. Os links novos deixam de depender do `JWT_SECRET`. Os
  de e-mails enviados antes disso valem até a próxima troca do `JWT_SECRET`; depois
  dela, quem quiser sair usa o link de um e-mail mais recente ou `/configuracoes`.
  Não reaproveite um valor vazado: com ele, qualquer pessoa monta o link de
  descadastro de um usuário cujo id conheça.

Grave o valor pelo prompt interativo do primeiro comando abaixo, ou com
`printf '%s'` no pipe, para não gravar uma quebra de linha no fim do segredo:

```bash
cd api && npx wrangler secret put UNSUBSCRIBE_SECRET --config ./wrangler.toml
# ou, sem quebra de linha:
printf '%s' "$NOVO_VALOR" | npx wrangler secret put UNSUBSCRIBE_SECRET --config ./wrangler.toml
```

Para rotacionar o `JWT_SECRET`:

1. Confira que o `UNSUBSCRIBE_SECRET` existe:
   `cd api && npx wrangler secret list --config ./wrangler.toml` (lista só os nomes).
   Se não existir, configure-o antes, como acima.
2. Se a rotação for por vazamento e o `UNSUBSCRIBE_SECRET` tiver o valor do
   `JWT_SECRET` antigo, troque os dois, cada um com um valor novo gerado à parte.
   Os links de descadastro já enviados param de valer, e quem quiser sair usa
   `/configuracoes` ou o link de um e-mail mais recente.
3. Gere o valor novo e grave: `npx wrangler secret put JWT_SECRET --config ./wrangler.toml`.
4. Resultado esperado: as sessões caem. Numa rotação planejada, os links de
   descadastro assinados com o `UNSUBSCRIBE_SECRET` continuam funcionando.

O `CF_ANALYTICS_TOKEN` só lê analytics da conta (Account Analytics: Read) e mede o uso
diário das cotas do plano Free. Rotacionar não afeta sessões nem links: crie o token novo com a
mesma permissão, grave com
`cd api && npx wrangler secret put CF_ANALYTICS_TOKEN --config ./wrangler.toml` e revogue o
antigo no painel. Uma medição que coincida com a troca grava `cloudflare_usage_error` e volta
no cron do dia seguinte. Criação do token em
[Observabilidade](observability.md#token-de-analytics-passos-do-operador).

`MAILJET_WEBHOOK_SECRET` é a senha do Basic Auth de `POST /notifications/mailjet-events`
(Event API unsub/spam). Sem ele a rota responde 404. Trocar o valor exige atualizar o
`Url` dos `eventcallbackurl` na Mailjet (usuário livre, ex. `mailjet`; a senha é o
segredo). Grave com
`cd api && npx wrangler secret put MAILJET_WEBHOOK_SECRET --config ./wrangler.toml`.
Passos de cadastro do callback: ADR-020.

## Tokens da Cloudflare no CI

Hoje os workflows `deploy-api`, `deploy-web` e `radar-sync` leem o mesmo secret
`CLOUDFLARE_API_TOKEN`. Quem consegue alterar o `radar-sync` em qualquer branch,
por `workflow_dispatch`, ou alterar os deploys na `main`, alcança todos os
recursos que o token cobre. As actions de terceiros ficam
pinadas por SHA completo, com a versão em comentário; a revisão do PR confere que
nenhuma referência voltou a usar tag. Esta proposta reduz o alcance do token e depende de
configuração do operador na Cloudflare e nas configurações do repositório.

Passos propostos:

1. No painel da Cloudflare, em My Profile > API Tokens, crie três tokens com o
   mínimo de permissão.
   - `radar-sync`, escopo na conta: D1 Edit.
   - `deploy-web`, escopo na conta: Cloudflare Pages Edit.
   - `deploy-api`, escopo na conta: Workers Scripts Edit e D1 Edit.
2. No repositório, em Settings > Environments, crie os environments `deploy-api`,
   `deploy-web` e `radar-sync`. Em cada um, restrinja Deployment branches and tags
   a `main`.
3. Grave cada token como secret do environment correspondente, com o nome
   `CLOUDFLARE_API_TOKEN`, e mantenha `CLOUDFLARE_ACCOUNT_ID` nos secrets do repositório.
4. Nos workflows, adicione `environment: <nome>` ao job que usa o token. Essa
   mudança de YAML vai em PR à parte, depois que os secrets existirem.
5. Depois do primeiro deploy e da primeira execução do `radar-sync` com os
   tokens novos, apague o `CLOUDFLARE_API_TOKEN` antigo dos secrets do repositório
   e revogue-o no painel.

O job de deploy da API aplica a migration e publica o Worker em sequência, por
isso o token dele leva Worker e D1. Se a conta tiver mais de um banco,
restrinja a permissão de D1 ao banco `palpitae` quando o painel oferecer essa opção.

## Migrações

Toda migration segue a regra de expand/contract de
[docs/operations/migrations.md](operations/migrations.md): o workflow aplica a migration
antes de publicar o Worker, e o Worker anterior precisa continuar funcionando se a
publicação falhar.

A migração `0017_sessions_valid_after.sql` adiciona `users.sessions_valid_after`
(inteiro, vazio por padrão), usada por "Sair de todos os dispositivos". O workflow
de deploy da API aplica a migração antes de publicar o Worker. Sem ela, a consulta
de sessão falha e as rotas autenticadas respondem 503, por isso a ordem do
workflow importa.

A migração `0016_match_locked_at.sql` cria `matches.locked_at` e a preenche só nos
jogos com status `live` ou `finished`, pela mesma regra do sync. O workflow de
deploy da API aplica a migração antes de publicar o Worker.

A migração `0015_access_controls.sql` cria as tabelas de bloqueio de membros,
revogação de sessões e contadores. O workflow de deploy da API aplica as migrações
antes de publicar o Worker. Sem a migração, a verificação de sessão responde 503
nas rotas autenticadas, escritas e OAuth respondem 503 e leituras anônimas passam
sem contador. Os crons removem contadores e revogações expirados, mas não removem
bloqueios de membros.

# DESIGN

Regras de motion, toque, cor e dados extremos do app web (`web/`). Cada regra traz o porquê e a origem num comentário com a data. Os valores moram em `web/src/styles/variables.css`; as regras marcadas com "Check" falham num teste quando o código as quebra, e as sem "Check" dependem de quem escreve e de quem revisa.

## Motion

- **Só `transform` e `opacity` se movem. Largura, altura, margem, `padding` e posição nunca transicionam; a única exceção é a altura medida do `Collapse`.**
  Why: da skill `animate`, adotada pelo operador para esta rodada: "They skip layout and paint and run on the GPU"; `height` só se tolera em acordeão, onde não há equivalente em `transform`.
  <!-- 2026-12-01: DECISOES.md, regras comuns: "só `transform` e `opacity` (salvo exceção justificada na skill)"; spec do polimento: "altura medida é a exceção documentada do recolher"; porquê da skill animate -->
- **Nada anima em ação de teclado nem de alta frequência: troca de aba, troca de rodada, ranking, valor do placar ao tocar "+" e "−", números do resumo da rodada e contador de progresso.**
  Why: o número do placar "é lido e corrigido em toques seguidos".
  <!-- 2026-12-01: DECISOES.md, regras comuns: "nada animado em ação de teclado ou de alta frequência"; palpitae 6: "Ranking, troca de aba e troca de rodada continuam sem animação"; spec, Out of Scope: "O número é lido e corrigido em toques seguidos" e "Alta frequência" -->
- **No Simular, a linha que mudou de posição só leva sinal em ajuste isolado (mais de 400 ms desde o anterior) e nos presets Galera, Sortear e Limpar: fade de `opacity` 0,6→1 em `--duration-collapse` com `--ease-out` (`StandingsDraft.tsx:146-154`). Toques em sequência, teclado (`event.detail === 0`) e movimento reduzido não sinalizam. O toque no resumo rola até a linha e a marca na chegada, depois do `scrollend`; sem `scrollend`, espera a rolagem parar (`StandingsDraft.tsx:196-225`).** Check: e2e `standings-simulation.spec.ts` › "rajada de toques a menos de 400 ms muda posições sem novo fade; presets e isolado sinalizam", "Enter no stepper e no resumo não gera fade e rola sem animação" e "sem scrollend, a marca chega só depois da rolagem terminar" e o caso de movimento reduzido `toque no resumo leva ao time a 320 px no tema dark (reduce)`.
  Why: o piscar em todo toque de "+" e "−" era sinal de alta frequência, e a marca antes da linha chegar apontava para o lugar errado.
  <!-- 2026-12-10: design polish, fatia 01 (#890); decisão do operador de 09/12 por Q&A: "fade in parcial só no ajuste isolado (0,6→1 em `--duration-collapse`, `--ease-out`; sem sinal em toques com <400 ms de intervalo; presets com sinal; marca na linha de destino do resumo)" -->
- **Cada elemento anima em até 300 ms, modal incluído.**
  Why: da skill `animate`, adotada pelo operador para esta rodada: "A 180ms dropdown feels more responsive than a 400ms one."
  <!-- 2026-12-01: DECISOES.md, regras comuns: "UI abaixo de 300 ms, modal e drawer até 300 ms"; porquê da skill animate -->
- **O brilho do esqueleto é o único movimento em laço e a única exceção aos 300 ms: passa em `--duration-skeleton-sweep`, em `linear`, só enquanto o conteúdo carrega, um por área. As barras aparecem depois de `--delay-skeleton` (200 ms), com fade de `--duration-collapse`; um esqueleto que sucede outro do mesmo grupo e área continua do mesmo ponto, sem novo atraso, e o de outro grupo começa do zero. Com movimento reduzido não há brilho.** Check: e2e `skeleton-anchors.spec.ts` › "da carga do grupo à dos jogos não pisca nem recomeça" e "com movimento reduzido não há brilho".
  Why: carga curta não deve piscar, e um brilho por área custa duas animações por tela, contra dezenas com um por barra.
  <!-- 2026-12-22: resposta do operador por Q&A: permitir o brilho só durante a carga, depois de 200 ms, um por área, parado com movimento reduzido -->
- **Curva e duração só por token de `variables.css`: `--ease-out` em entrada, saída, pressão e altura; `--ease-in-out` em movimento na tela; `--ease-color` em hover e troca de cor. Valor escrito à mão (`ease`, `200ms`, `cubic-bezier(...)`) nunca fora da folha de tokens, e `ease-in` nunca.**
  Why: o motion antigo usava a curva nativa `ease` e durações digitadas à mão; `ease-in`, segundo a skill `animate` adotada pelo operador para esta rodada, "starts slow, delaying the exact moment the user is watching."
  <!-- 2026-12-01: DECISOES.md, regras comuns: "`ease-out` em entrada e saída"; spec, Problem Statement: "usa a curva nativa `ease` e durações digitadas à mão"; spec, Tokens e base de movimento; porquê da skill animate -->
- **`transition` lista as propriedades. `transition: all` nunca.**
  Why: da skill `animation-performance`, adotada pelo operador para esta rodada: "`all` animates whatever changes next, including layout properties nobody intended to animate."
  <!-- 2026-12-01: regra e porquê da skill animation-performance ("Never `transition: all`"), que o operador mandou aplicar em 2026-11-30; #832 (fim do `transition: all`); ticket 09 do polimento -->
- **Entrada parte de `opacity: 0` e de uma escala por token (`--scale-menu-from`, `--scale-modal-from`, `--scale-tooltip-from`). `scale(0)` nunca.**
  Why: da skill `animate`, adotada pelo operador para esta rodada: "Nothing in the real world appears from nothing."
  <!-- 2026-12-01: DECISOES.md, regras comuns: "nunca `scale(0)`"; spec, Modal e menus; porquê da skill animate -->
- **Movimento reduzido: escala e deslocamento só pelos tokens `--scale-*` e `--offset-*`, que o bloco `prefers-reduced-motion` de `variables.css` põe em 1 e em 0. Opacidade e cor continuam. Keyframe que move algo sem token traz o próprio bloco reduzido.**
  Why: da skill `animate`, adotada pelo operador para esta rodada: "Reduced motion means fewer and gentler animations, not zero."
  <!-- 2026-12-01: DECISOES.md, regras comuns: "`prefers-reduced-motion` respeitado em tudo que entrar"; spec, Base de movimento reduzido; porquê da skill animate -->
- **Aviso temporário fica inline, com `role="status"`, e entra e sai pelo `Collapse` (altura medida e opacidade em `--duration-collapse` com `--ease-out`). Nunca some de uma vez empurrando a página, e toast flutuante nunca.**
  Why: "Você entrou em X" e "Configuração salva com sucesso." "somem de uma vez e puxam a página uns 55 px para cima, às vezes no momento em que a pessoa toca num stepper."
  <!-- 2026-12-01: DECISOES.md, palpitae 2: "continuam inline, mas recolhem com transição de altura e opacidade em vez de sumir e empurrar a página"; palpitae 1: "Sonner não entra"; spec, Problem Statement -->
- **A confirmação de "salvo" anima só na transição para salvo, depois do `ok` do servidor: o check do jogo e, no botão único, o check e a cor de "Tudo salvo", que sai com a mesma transição no fim dos 2,5 s. "Salvar" para "Salvando..." é imediato. Montagem da rodada e modo otimista nunca animam.** Check: e2e `save-confirmation.spec.ts`.
  Why: o palpiteiro precisa "saber o que mudou agora" e não "ver o check acender e apagar num erro".
  <!-- 2026-12-01: spec, histórias 8 e 9 e Confirmação, avisos e momentos únicos: "nunca na montagem nem no modo otimista" -->
  <!-- 2026-12-05: redesign Caderneta, ticket 03: confirmação no botão único e erro por jogo -->
  <!-- 2026-12-05: polimento pós-redesign, decisão 1 do operador: "mantém a tinta `--color-mine` no "Tudo salvo" e acrescenta o check desenhado antes do rótulo, com saída suave da cor" -->
- **A aba Palpitar tem um só botão de salvar. Ele diz "Tudo salvo" só quando a rodada exibida não tem envio em curso, palpite a enviar, jogo pela metade nem erro na tela, e houve um envio confirmado nela ou todo jogo aberto tem palpite salvo. Sem isso, e sem nada digitado, diz "Nenhum palpite novo", desabilitado.** Check: `PredictionsTab.save.test.tsx`.
  Why: um "Salvar" por jogo mais um "Salvar todos" davam onze botões para uma ação, e "Tudo salvo" ao lado de um jogo recusado afirmaria o que o servidor não confirmou.
  <!-- 2026-12-05: redesign Caderneta, decisão 3 do operador: "um botão "Salvar N palpites" que vira "Tudo salvo"" -->
  <!-- 2026-12-05: polimento pós-redesign, decisão 2 do operador: "Rodada sem palpite: o botão diz "Nenhum palpite novo" (desabilitado)" -->
- **Falha do envio inteiro (rede, tempo esgotado, qualquer 5xx ou 4xx) mantém o valor digitado e o rascunho, com o erro junto a cada jogo enviado. Só a recusa de um jogo (travado ou inexistente na resposta do lote, ou 4xx no envio de um jogo só) devolve o palpite salvo, sem nenhum quadro com o valor recusado. O rascunho enviado só sai depois da resposta.** Check: `PredictionsTab.save.test.tsx` e e2e `save-confirmation.spec.ts`.
  Why: o palpite digitado não pode se perder por um erro do envio, e o valor recusado de um jogo não pode parecer valer.
  <!-- 2026-12-05: redesign Caderneta, ticket 03: "O rascunho local continua intacto em erro"; #841 e #842: devolução do placar no 4xx; revisão da #849: 4xx do lote inteiro apagava os palpites digitados -->
- **Jogo sem palpite mostra o campo vazio com "–" e o texto "sem palpite", nunca "0 × 0" preenchido.** Check: `MatchCard.test.tsx` › "jogo sem palpite começa com os campos vazios".
  Why: o 0 × 0 de enfeite parece palpite feito.
  <!-- 2026-12-05: redesign Caderneta, ticket 03 -->
- **Entrada em sequência termina em até 300 ms no total, e o botão principal fica clicável desde o primeiro quadro.**
  Why: a confirmação não pode "atrasar o botão de compartilhar no WhatsApp ou de ir para o grupo".
  <!-- 2026-12-01: spec, história 13 e Confirmação, avisos e momentos únicos: "até 300 ms no total, com o CTA clicável desde o primeiro quadro" -->
- **Entrada em sequência usa intervalos não uniformes entre os itens (50, 90 e 120 ms), nunca um passo fixo.**
  Why: da skill `choreograph`, adotada pelo operador para esta rodada: "Equal gaps read as mechanical."
  <!-- 2026-12-02: resposta do operador por Q&A ao item 4 da #843: escrever citando a skill `choreograph`; spec do polimento: "não uniforme", intervalos de 50, 90 e 120 ms -->
- **Celebração só em momento naturalmente único (grupo criado, entrada no grupo), sem estado de "já visto".**
  Why: momento único dispensa esse estado, e repetir cansa.
  <!-- 2026-12-02: resposta do operador por Q&A ao item 3 da #843: "momento único dispensa esse estado, e repetir cansa"; DECISOES.md, palpitae 3 -->

## Interaction

- **Hover só em `@media (hover: hover) and (pointer: fine)`.**
  Why: "Depois de tocar no '+' do placar, o botão fica verde até a pessoa tocar em outro lugar."
  <!-- 2026-12-01: DECISOES.md, regras comuns: "hover só em `@media (hover: hover) and (pointer: fine)`"; spec, Problem Statement -->
- **Todo pressionável tem estado de pressão: `:active` com `transform: scale(var(--scale-press))` em `--duration-press`. O stepper do placar e as linhas de lista pressionam só com cor. `-webkit-tap-highlight-color: transparent` só entra junto da pressão.** Check: e2e `touch-press.spec.ts`.
  Why: o stepper divide borda com o campo do placar e a escala "abriria fresta entre eles"; sem estado de pressão o app dava só um retorno visual, o hover preso.
  <!-- 2026-12-01: DECISOES.md, regras comuns: "`:active` com `scale(0.97)` em botões; `-webkit-tap-highlight-color: transparent` com estado próprio de pressão"; spec, Toque e plataforma: "pressão só de cor se a escala abrir fresta entre os segmentos"; spec, Problem Statement: "Só um botão do app responde à pressão" -->
- **Controle desabilitado e linha sem ação não pressionam: o `:active` fica em `:not(:disabled)` e fora de `[aria-disabled='true']`.**
  Why: um controle desabilitado que reage ao toque parece acionável; "Acender a linha ao toque indicaria uma ação que não existe."
  <!-- 2026-12-02: resposta do operador por Q&A ao item 6 da #843: "reagir parece acionável"; PR #834: "Acender a linha ao toque indicaria uma ação que não existe" -->
- **`:focus-visible` fica fora do media query de mouse e vale para todo ponteiro.**
  Why: o foco de teclado vale para qualquer ponteiro.
  <!-- 2026-12-02: resposta do operador por Q&A ao item 7 da #843: "o foco de teclado vale para qualquer ponteiro"; PR #834: "O foco de teclado não muda" -->
- **Campo de texto com 16 px em `(pointer: coarse)`; placar com `inputMode="numeric"` e `pattern="[0-9]*"`; "+" e "−" com `touch-action: manipulation` e `user-select: none`.** Check: e2e `mobile-native.spec.ts` › "campos com pelo menos 16 px, para o iOS não dar zoom ao focar".
  Why: "O iOS dá zoom ao focar campo abaixo de 16 px e não volta sozinho."
  <!-- 2026-12-01: DECISOES.md, regras comuns: "inputs com 16 px em `pointer: coarse`; `inputmode` e `autocomplete` certos"; PR #833, "Por que cada valor" -->
- **Alvo de toque de 44 px de altura em `(pointer: coarse)`; com mouse, o tamanho do desktop continua.** Check: e2e `mobile-native.spec.ts` › "Anterior, Próxima, seletor de rodada e menu do grupo com alvo de 44 px".
  Why: "para não errar o toque."
  <!-- 2026-12-01: spec, história 6: "Anterior, Próxima, o seletor de rodada e o menu do grupo tenham alvo de 44 px, para não errar o toque" -->
- **Exceção: os controles de manipulação contínua do simulador têm 44 px com qualquer ponteiro (`StandingsTab.module.css:378-380,461-465`; `StandingsDraft.module.css:46,53-54,123`).** Check: e2e `standings-simulation.spec.ts` › altura mínima de 44 px no seletor (a 1440 px) e no stepper (a 1024 px).
  Why: o simulador é toque repetido em "+" e "−"; 44 px no desktop não atrapalha e evita dois tamanhos para o mesmo controle.
  <!-- 2026-12-10: design polish, decisão estrutural da análise: "documentar a exceção (controles de manipulação contínua)"; #888 registrou a exceção -->
- **`100dvh` nas raízes do app, `100svh` em Login, Convite e Landing, `100vh` nunca.**
  Why: "Com a barra de endereço visível, o `100vh` antigo passava da área visível e deslocava o cartão de Login e de Convite para baixo do centro."
  <!-- 2026-12-01: DECISOES.md, regras comuns: "`100dvh` no lugar de `100vh`"; PR #833, "O que muda" -->
- **O app instalado na tela inicial é alvo: o viewport declara `viewport-fit=cover`, e todo elemento fixo ou colado a uma borda soma `env(safe-area-inset-*)` do lado em que encosta (cabeçalhos, barra de salvar, banner de cookies, modal).** Check: e2e `mobile-native.spec.ts` › "cabeçalho e barra de salvar fora do entalhe e do indicador de início" e `indexHtml.test.ts`.
  Why: "a barra 'Salvar todos' fica sob o indicador de início, porque o viewport não declara `viewport-fit=cover`."
  <!-- 2026-12-01: DECISOES.md, palpitae 5: "App instalado: é alvo. Entram `viewport-fit=cover` e áreas seguras no cabeçalho e na barra 'Salvar todos'"; ticket 03, comentário do review: "fixed sem área segura lateral no banner de cookies e no modal"; spec, Problem Statement -->
- **O `body` não leva recuo lateral de área segura: a barra pinta de borda a borda, e o conteúdo dela e o de cada tela somam `max(token, env(safe-area-inset-*))`.** Check: e2e `mobile-native.spec.ts` › "barras de borda a borda e conteúdo fora do recuo nas telas logadas" e "barra de borda a borda e conteúdo fora do recuo nas telas públicas".
  Why: "A barra preta começa em x = 47 e deixa faixas claras dos dois lados; o primeiro controle fica em x = 94".
  <!-- 2026-12-05: polimento pós-redesign, consistencia.md, achado 10, paisagem de 844×390 com recuo lateral de 47 px -->
- **Contêiner rolável interno leva `overscroll-behavior: contain`: a rolagem que chega ao fim não vaza para a página (`Modal.module.css:95`, `StandingsDraft.module.css:29,118`, `GroupDetailPage.module.css:522`).** Check: e2e `mobile-native.spec.ts` › "Simular e seletor da Tabela têm higiene de toque e seguram a rolagem interna".
  Why: a rolagem da tabela e do painel do Simular arrastava a página junto no celular.
  <!-- 2026-12-10: design polish, laudo break-ui-mobile BU2; #888 (simulador) e #889 (página compartilhada) -->
- **Modal e menu usam `@base-ui/react`, só Dialog e Menu, estilizados à mão com os tokens. Outro componente do pacote pede ADR nova, e Sonner nunca entra.**
  Why: "Foco preso, rolagem travada e Escape não se fazem bem à mão", e o Base UI "é headless e o estilo continua feito à mão com os tokens, o que preserva a intenção do ADR".
  <!-- 2026-12-01: DECISOES.md, palpitae 1; PR #835, "No código": "só Dialog e Menu, headless, estilizados à mão com os tokens; Sonner fora; outro componente pede ADR nova" -->
- **Modal continua centralizado no celular, sem folha inferior.**
  Why: a folha com arrasto traz gesto e outro componente do Base UI.
  <!-- 2026-12-02: resposta do operador por Q&A ao item 5 da #843: "a folha com arrasto traz gesto e outro componente do Base UI"; DECISOES.md, palpitae 4 -->
- **Overlay pesado (modal, menu) e qualquer dependência do mesmo porte carrega em chunk próprio, no primeiro uso. Nunca entra no chunk de uma tela que não o abre.**
  Why: separar o Base UI levou o Header de 48,8 para 3,1 kB gzip (#835).
  <!-- 2026-12-02: resposta do operador por Q&A ao item 9 da #843: regra geral de dependência para overlay pesado, citando o ganho da #835 (Header de 48,8 para 3,1 kB gzip) -->
- **O tooltip tem fundo opaco. O app e as páginas estáticas não usam `backdrop-filter`.** Check (suíte E2E noturna): e2e `overlays.spec.ts` › "o tooltip tem fundo opaco e sem desfoque".
  Why: o fundo opaco dá contraste constante ao texto sobre qualquer conteúdo.
  <!-- 2026-12-05: redesign Caderneta, ticket 08 -->

## Layout

- **Texto que vem de dado (nome de time, de grupo ou de usuário) nunca define a largura do contêiner: o filho de flex ou de grid leva `min-width: 0` e quebra (`overflow-wrap: anywhere`, `hyphens: auto`) ou corta com reticências, e o nome inteiro fica em `title` ou no rótulo para leitor de tela.** Check: e2e `extreme-data.spec.ts` › "pior caso a 320 px: nenhuma tela rola para o lado".
  Why: "a coluna crescia com a palavra mais longa e a aba Palpitar rolava 74 px para o lado a 320 px."
  <!-- 2026-12-01: ticket 05, comentário do coordenador: decisão 4, "nome de time: escudo acima do nome abaixo de 360 px + hyphens:auto"; PR #837, "O que muda" -->
- **Conteúdo que chega depois (nome do grupo, respostas de compartilhar, ficha pública) não move o que já está visível: a reserva tem as dimensões finais e usa o esqueleto da regra abaixo (`GroupHeaderPlaceholder.tsx`, `StandingsDraft.module.css:395-415`, `StandingsTab.module.css:231-242`, `PublicEntry.tsx`). Nome e rótulo que mudam reservam o maior texto (`StableLabel`).** Check: e2e `group-header-loading.spec.ts`, `public-entry-loading.spec.ts` e `standings-simulation.spec.ts` › "compartilhar não move o simulador depois de aberto".
  Why: a ficha do link público descia o CTA 150 px e as respostas do Compartilhar moviam a caixa do simulador 29–65 px, no momento em que a pessoa toca.
  <!-- 2026-12-10: design polish, laudo layout-shift LS3 e LS4; #886 (fichas públicas), #889 (página compartilhada), #892 (compartilhar do simulador) -->
- **A letra segue a preferência do navegador: `html` usa `font-size: 100%`, e o limite de tela que depende de caber texto vai em `em` (22.4375em = 359 px na letra padrão), para a letra maior cair no arranjo compacto. Coluna de texto usa `rem`; alvo de toque e ícone continuam em px.** Check: e2e `browser-font-size.spec.ts` (20 e 24 px a 320, 390 e 1280 px).
  Why: com limites em px, a letra de 24 px apagava os nomes do Ranking e da Tabela e sobrepunha os botões de placar.
  <!-- 2026-12-23: resposta do operador por Q&A: respeitar o tamanho de letra do navegador -->
- **Esqueleto (`components/Skeleton`) é a exceção à reserva estática: pode ter brilho, só durante a carga. Vale para o Painel, Palpitar, Ranking no celular, Palpites do grupo, Tabela, Membros com os pedidos de entrada, para a janela de palpites do membro e para a abertura do grupo; na pré-temporada, Palpitar e Grupo usam o esqueleto de membros. A abertura direta em uma aba só usa o esqueleto dela quando o acesso não depende do dado: Membros mantém "Carregando grupo..."; as reservas da regra acima usam os mesmos primitivos, com brilho só durante a carga e as mesmas dimensões. O tamanho vem da classe do componente real ou de unidade relativa, nunca de px próprio. O que só o dado decide (dias, fase eliminatória, nome em duas linhas, primeira visita sem a lista de grupos) não ganha reserva inventada. A forma da última visita fica no aparelho só em contagens e booleanos (`lib/visitShape.ts`) e sai no logout.** A quantidade de linhas vem do que já se sabe (total de membros, pedidos, última visita) ou de um número fixo, até o que cabe na tela. Check: e2e `skeleton-anchors.spec.ts` e `skeleton-tabs.spec.ts` (âncoras a 320, 390 e 1280 px e com fonte raiz de 20 px).
  Why: a tela crescia quando os jogos chegavam, e passava por dois textos de carga.
  <!-- 2026-12-22: resposta do operador por Q&A: permitir o brilho só durante a carga, depois de 200 ms, um por área, parado com movimento reduzido -->
- **O esqueleto do Painel repete a forma da última visita com as mesmas cascas do conteúdo (cartão, faixa de prazo, oferta de passkey): grupos ativos e encerrados, linhas de texto de cada cartão, faixa e convites de temporada. A memória guarda só contagens, nunca nome, texto ou id, e sai no logout. Sem memória: um cartão com pendência, sem faixa e sem convite; sem grupo na última visita: o estado vazio, sem cartão.** Check: e2e `skeleton-painel.spec.ts` e `painelShape.test.ts`.
  Why: a faixa de prazo que chega depois desce a lista 160 px a 320 e 390 px, e um cartão mostrado a quem não tem grupo promete o que não existe.
  <!-- 2026-12-22: ticket 02 dos esqueletos de carga: o Painel carrega já no formato da última visita -->
- **Iniciais e avatar contam por grafema (`src/lib/graphemes.ts`) e ignoram espaços antes do nome.**
  Why: o corte por code point mostrava só "👨" para uma família e um círculo vazio para "  Sam   Lee ".
  <!-- 2026-12-01: PR #837, "O que muda": "As duas funções de iniciais [...] contam por grafema com `Intl.Segmenter`" e "O avatar ignora espaços antes do nome" -->
- **Toda imagem remota que falha ao carregar cai num fallback neutro; hoje é o escudo com a sigla, como o Avatar.**
  <!-- 2026-12-02: resposta do operador por Q&A ao item 8 da #843: regra de classe, sem porquê; ticket 05, decisão 2: "como o Avatar" -->
- **No ranking, selo de membro é texto: no máximo uma linha sob o nome, na ordem rei da rodada, improvável, rodadas seguidas, exatos e admin. Os demais aparecem no modal de palpites do membro. Abaixo de 375 px sai o avatar, e abaixo de 360 px a coluna de exatos.** Check: e2e `leaderboard-badges-layout.spec.ts`.
  Why: até cinco pílulas por pessoa engrossavam a linha e competiam com posição e pontos.
  <!-- 2026-12-05: redesign Caderneta, ticket 04 -->
- **A partir de 1120 px o ranking fica numa coluna de 360 px ao lado dos jogos e a aba Ranking sai; `?tab=leaderboard` abre os jogos com o ranking inteiro na coluna.** Check: e2e `ranking-column.spec.ts`.
  Why: no computador a classificação só aparecia trocando de aba.
  <!-- 2026-12-05: redesign Caderneta, ticket 04 -->
- **A tabela do campeonato não rola de lado no celular: abaixo de 680 px ficam posição, time, P, J, V, E e D.** Check: e2e `ranking-column.spec.ts`.
  Why: a 320 px a tabela cortava colunas.
  <!-- 2026-12-05: redesign Caderneta, ticket 04 -->

- **No painel, a faixa de prazo fica acima das listas. A partir de 900 px, grupos ativos e encerrados ocupam duas colunas quando ambos existem, dentro de 1120 px.** Check: e2e `group-card-layout.spec.ts`.
  Why: o prazo, a ação de palpitar e o primeiro grupo precisam caber na primeira tela do celular.
  <!-- 2026-12-05: redesign Caderneta, ticket 05 -->

- **Convite, link do grupo e Entrar têm a logo completa na barra escura nos dois temas. O conteúdo fica em uma coluna aberta, com divisórias entre as linhas da ficha do grupo.**
  Why: quem chega por um link precisa identificar o bolão antes de decidir se entra.
  <!-- 2026-12-05: redesign Caderneta, ticket 06 -->

- **Imagem do produto na landing e nos guias é recorte de tela de celular a 360 px de CSS, gravado com pelo menos 1,75x de densidade, e aparece perto de 1:1. Tela de desktop reduzida nunca.** Check: e2e `landing.spec.ts` › "a 390 px cabe em 5.000 px, com login na primeira tela e capturas em tamanho legível".
  Why: a landing tinha 8.853 px no celular e "as 'capturas do produto' são telas de desktop reduzidas, ilegíveis".
  <!-- 2026-12-05: ticket 07 do redesign Caderneta; diagnostico.md, item 10 -->
- **Texto de tela não une rótulos com "·", "|" ou travessão: cada rótulo é um elemento separado com espaço no layout (`gap`), ou a frase usa vírgula.** Check: `rg` em `web/src` sem achar ` · ` em rótulo de tela (exceto selos do ranking no modal de palpites, imagem de compartilhamento, título de aba, texto de compartilhamento/WhatsApp, guias e Admin).
  Why: o espaço ou a frase mostra a relação entre os rótulos, e o leitor de tela pode soletrar o símbolo.
  <!-- 2026-12-24: pedido do operador: aplicar o post deslop-ui -->
- **Um só botão primário por grupo de ações; os demais do mesmo grupo ficam `secondary`.** Check: `RoundShareActions` quando marco e placar improvável aparecem juntos.
  Why: dois verdes lado a lado competem pela mesma ação.
  <!-- 2026-12-24: pedido do operador: aplicar o post deslop-ui -->

## Color

- **Cor só por token de `variables.css`. Hex e funções de cor literal ficam na folha de tokens, inclusive quando usados dentro de `color-mix()`.**
  Why: os dois temas compartilham as mesmas folhas de componente. O teste exige zero cores literais por folha.
  <!-- 2026-12-05: redesign Caderneta, ticket 01; limite por folha baixado a zero -->
- **Botão não tem contorno, nem o seletor segmentado e o atalho do aviso do Simular, nem os de `ShareButtons`; o selecionado do seletor se marca por preenchimento. `secondary`, `outline` e `danger` preenchem com `--color-button-fill` em repouso e com `--color-surface-elevated` em hover e pressão (`Button.module.css:43-79,92-112`; `StandingsTab.module.css:378-390,461-475`); `danger` em repouso é texto `--color-danger`; o vermelho cheio só aparece na confirmação. Recusar e Aceitar dos cookies são iguais entre si.** Check (suíte E2E noturna): e2e `button-variants.spec.ts`.
  Why: o contorno cinza era sobra do visual antigo, o perigo tinha duas aparências, e o preenchimento de repouso mais claro deixa hover e pressão visíveis.
  <!-- 2026-12-05: polimento pós-redesign, decisão do coordenador: "`secondary`/`outline` viram preenchimento sem borda; `danger` em repouso é texto `--color-danger`; vermelho preenchido só na confirmação" -->
  <!-- 2026-12-10: design polish, fatia 06 (#887): seletor e atalho do Simular e `ShareButtons` sem contorno, decisão 3 da análise: "segue a decisão de 05/12 (botão sem contorno)"; #892 alinhou o preenchimento de repouso -->
- **Controle desabilitado usa `--opacity-disabled`. O botão primário desabilitado, como o da barra de salvar, troca o verde por `--color-surface-elevated` com `--color-text-secondary`, sem opacidade.**
  Why: havia três opacidades (0,35, 0,5 e 0,7) e o verde-limão a 50% ainda parecia acionável.
  <!-- 2026-12-05: polimento pós-redesign, achado 15 da auditoria de consistência -->
- **Verde-limão preenche ações e selos com texto escuro. No tema escuro, também marca foco, aba e progresso. Links e texto verde usam `--color-accent`. Nenhum tema usa brilho verde.** Check: `tokens.test.ts` mede contraste dos pares da paleta A.
  Why: sobre branco, o verde-limão mede 1,5:1. Os tokens de texto, controles e traços precisam de contraste nos dois temas.
  <!-- 2026-12-05: redesign Caderneta, contrato visual da direção A -->
- **Nenhuma barra lateral colorida como destaque de cartão ou linha; selo ou texto marca o estado (ex.: ×2 no jogo em dobro).** Check: `MatchCard` sem `box-shadow` inset colorido.
  Why: o selo já comunica o estado com texto; a barra repete a informação só pela cor.
  <!-- 2026-12-24: pedido do operador: aplicar o post deslop-ui -->
- **Id interno nunca aparece na tela; sem nome amigável, o campo some.** Check: cabeçalho do grupo e cartão do painel omitem campeonato sem `competition_name`.
  Why: `competition_id` e similares são chave de API, não rótulo para o palpiteiro.
  <!-- 2026-12-24: pedido do operador: aplicar o post deslop-ui -->
- **Página estática (guias, privacidade, 404) não tem paleta própria: `web/build/guides.ts` lê os tokens de `variables.css` no build e os declara em `:root` e `:root[data-theme="light"]`.** Check: `guides.test.ts` › "declara a paleta de variables.css e não escreve cor fora dos tokens".
  Why: o CSS à parte ficou com as cores antigas depois que o app trocou de paleta.
  <!-- 2026-12-05: ticket 07 do redesign Caderneta: "o `PAGE_CSS` passa a declarar os mesmos tokens da paleta A" -->
- **Tema segue o sistema no primeiro acesso (`prefers-color-scheme`). A escolha Sistema, Claro ou Escuro fica no aparelho; `data-theme` no `<html>` vale sobre o sistema; um script inline aplica a escolha antes da primeira pintura, inclusive nas páginas estáticas.** Check: `theme.test.ts`, e2e `theme-preference.spec.ts`, `csp:verify`.
  Why: o operador pediu seguir o sistema desde o primeiro acesso, sem flash e sem divergência de hidratação ao ligar o tema claro em produção.
  <!-- 2026-12-05: redesign Caderneta, ticket 09; spec, decisão 2 -->

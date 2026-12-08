# Santarém Score — Contexto do Projeto

> Este ficheiro existe para que qualquer sessão do Claude Code que abra esta
> pasta arranque já a par de tudo — stack, decisões tomadas, porquês, bugs já
> resolvidos e o que falta. Foi escrito a partir de uma conversa longa (Cowork)
> onde o projeto foi analisado, ligado ao Supabase e sujeito a uma reformulação
> visual e de UX. Fala-se **português de Portugal** neste projeto — o
> utilizador (Bruno) prefere respostas razoavelmente concisas e comunica-se
> sempre em PT-PT.

## O que é

App em React Native / Expo (iOS + Android) para acompanhar as divisões
distritais de futebol da Associação de Futebol de Santarém (AF Santarém):
classificações, jogos ao vivo/agendados/terminados, favoritos por clube, e um
"Painel de Colaborador" para representantes de clubes registarem golos/cartões
em tempo real.

**IMPORTANTE:** o projeto **não tem, nem teve, qualquer parceria oficial**
com a Associação de Futebol de Santarém. É um projeto pessoal do Bruno. Não
apresentar a app como oficial nem sugerir isso em comunicação, textos da UI,
etc.

## Estado atual (muito resumido)

- ✅ Ligado a um Supabase real (projeto `santarem-score`, ver secção Supabase)
  — já não há dados mock/hardcoded.
- ✅ 42 clubes reais + emblemas (badges) já estão no Supabase Storage/tabela.
- ✅ Autenticação de colaboradores (login por email/password, sem signup público)
  com RLS a proteger `matches`/`match_events`.
- ✅ Fila offline de eventos (AsyncStorage) com sincronização automática.
- ✅ Identidade visual própria (verde floresta + âmbar, nada de "verde
  elétrico" genérico de template) — ver secção Tema.
- ✅ Resultado em estilo simples (`ScoreDisplay`: números grandes na cor do tema; em direto, etiqueta vermelha com o minuto na página do jogo). Substituiu o marcador LED 7-segmentos, que destoava do resto da app (`ScoreboardPlate`/`SegmentDisplay` apagados).
- ✅ Transição "FLIP" do placar/emblemas entre a lista de jogos e a página do
  jogo (ver secção "Transições e animações" — é a parte mais delicada do
  código, ler antes de mexer).
- ✅ Gesto de arrastar (swipe) para percorrer circularmente competições/
  divisões no Início e em Competições.
- ✅ Calendário oficial 2026/27 importado (552 jogos: 1.ª Div. 240, 2.ª Div.
  Série A 156, Série B 156) a partir dos comunicados 013 e 018 da AF Santarém
  (migração `importar_calendario_2026_27`). Os "16 jogos de teste" antigos
  eram na verdade as jornadas 1 e 2 reais (estavam mal etiquetados como 3 e
  4) e foram reaproveitados: mantêm resultados e eventos.
- ✅ Registo retroativo por admin: botão "Registar/Corrigir resultado (Admin)"
  em `match/[id].tsx` → `RegisterResultModal` → função SQL
  `admin_register_match_result` (ver secção Supabase).
- ✅ Avisos de segurança do Supabase resolvidos (migração
  `corrigir_avisos_seguranca`), exceto 2 — ver secção própria.
- ✅ Build Android real via EAS (`eas.json`, perfil `preview` → APK interno)
  já corrida e a funcionar bem no telemóvel do Bruno.
- ✅ Tocar numa notificação abre o ecrã do jogo (`NotificationNavigator` em
  `app/_layout.tsx`, usa `data.matchId`); com a app aberta o push do sistema
  fica suprimido porque o `RealtimeGoalWatcher` já mostra o seu banner.
- ✅ Emblemas de clubes são ligações para `/club/[id]` via
  `src/components/ClubBadgeLink.tsx` (usar sempre que um emblema aparece fora
  da própria ficha); na classificação e nos favoritos é a linha/chip inteira.
- ✅ Relógio de jogo: o colaborador inicia/termina as partes no painel (RPC
  `set_match_period`, hora do servidor); `matches.period_started_at` +
  `minute_offset` e os clientes calculam o minuto (`src/utils/matchClock.ts`,
  `useNow`).
- ✅ Push de início e fim de jogo: trigger `notify_match_status` em `matches`
  (scheduled/postponed→live = MATCH_START; live→finished = MATCH_END; o
  registo retroativo nunca notifica). Preferências por aparelho em
  `push_tokens.notify_goals/notify_start/notify_end` (na app os três vêm ligados por
  predefinição), geridas pelos 3 switches do Perfil (`getPushPrefs`). Intervalo/2.ª parte não notificam.
- ✅ Lembrete 15 min antes: `pg_cron` corre `send_match_reminders()` todos os
  minutos (job `lembrete-jogos-15-min`); para jogos `scheduled` que começam nos
  próximos 15 min e com `matches.reminder_sent_at` nulo, marca-o e chama a Edge
  Function com `MATCH_REMINDER`. Usa a mesma preferência do "Início de Jogo"
  (`notify_start`). Se se mudar a hora de um jogo já avisado, pôr
  `reminder_sent_at = null` para reavisar.
- ✅ Ficha do clube tem separadores "Jogos e Resultados" / "Estatísticas"
  (`ClubStats`, `src/utils/clubStats.ts`): posição, forma (últimos 5), casa/fora,
  golos por jogo, jogos sem sofrer, maior vitória/derrota (sem disciplina, a pedido). Calculado no
  cliente a partir dos jogos terminados. Não há melhores marcadores de propósito:
  os colaboradores nem sempre indicam o jogador do golo.
- ✅ Partilhar jogo como imagem: ícone no cartão do placar (`app/match/[id].tsx`)
  → `MatchShareCard` (cartaz 4:5, fundo floodlights + degradé azul (cor da AF Santarém); emblemas sem círculo; estádio sempre, divisão/
  série/jornada, emblemas; ao centro hora (agendado), resultado + minuto (direto)
  ou resultado final) desenhado fora do ecrã só durante a partilha, capturado
  com `react-native-view-shot` a 1080×1350 depois de os 2 emblemas carregarem, e
  enviado com `expo-sharing`. Módulos nativos novos → exige nova build.
- ✅ Logótipos: `assets/images/app-logo.png` é o logótipo da app (de onde saem
  `icon.png`, os `android-icon-*`, `splash-icon.png` e `favicon.png`, gerados com
  Pillow; fundo do ícone/splash `#0c1326`); `af-santarem.png` é o da AF Santarém
  (aparece no canto superior esquerdo do cartaz de partilha). Mudar o ícone exige
  nova build.
- ✅ Zona admin (`app/admin.tsx`, entrada em Perfil → "Zona Admin · Colaboradores", só
  para `role = admin`): criar conta de colaborador (email + palavra-passe, com
  "Gerar") ligada a UM clube, mudar de clube, nova palavra-passe, retirar acesso
  (passa a `role = user`; a conta fica). Tudo passa pela Edge Function
  `admin-manage-users` (`src/services/adminUsers.ts`), que valida o token, confirma
  `profiles.role = 'admin'` e usa a chave de serviço; contas admin nunca se alteram
  por ali. Um colaborador = um clube (`profiles.collaborator_club_id`).
- ✅ Barra de separadores e painéis (Modal) somam `useSafeAreaInsets().bottom`
  (`useSheetBottomPadding`): com a navegação de 3 botões do Android (edge-to-edge)
  ficavam por baixo deles.
- ✅ Cabeçalho (`AppHeader`/`HeaderShell`): integrado no fundo (mesma cor dos ecrãs,
  fio fino por baixo), logótipo da app, título grande e, no Início, lupa em botão
  redondo. Os cabeçalhos nativos dos ecrãs em pilha usam as mesmas cores (fundo = cor do
  ecrã, texto forte), por isso a barra de estado volta a ser `auto`. A lupa abre
  `app/search.tsx` (clube ou estádio, sem ligar a acentos). Quem criar um ecrã novo deve
  usar um destes cabeçalhos. (A 1.ª versão era um degradé verde com fio âmbar; ficou
  no histórico do git, commit ce38a3f, se se quiser voltar.) Fundo `StadiumTexture grass`
  também em Competições, Favoritos, Clubes, Perfil, ficha do clube, pesquisa e seleção
  de clubes.
- ✅ Sem clubes favoritos é permitido: o Início mostra um cartão "Segue os teus
  clubes" com botão "Adicionar" e os Favoritos têm "Adicionar favoritos"; ambos
  abrem `(onboarding)/select-clubs` (grelha de 3 colunas por divisão, com pesquisa; fora da 1.ª utilização mostra
  seta de voltar e "Concluir"). Perfil sem foto: email + papel.
- ✅ **Registos (logs)** — três camadas, só o admin lê (RLS), no SQL Editor/Table Editor:
  - `audit_log` (servidor, à prova de adulteração: trigger bloqueia UPDATE/DELETE):
    quem (`actor_email`, papel, IP, user-agent), quando e o quê. Triggers em
    `matches` (`match.start/halftime/second_half/end/score_change/rescheduled/
    reminder_sent`...), `match_events` (`event.add/delete` com tipo, minuto, jogador),
    `profiles` (`profile.change`), login (`auth.login`, via `last_sign_in_at`), mais
    `lineup.set` (dentro de `set_match_lineup`, com o onze antes/depois) e `admin.*`
    escritos pela Edge Function `admin-manage-users` (criar conta, mudar clube, retirar
    acesso, repor palavra-passe — nunca a palavra-passe — e `admin.denied`). `source`:
    app / retroactive / system / db / admin_function. Escrita central em
    `audit_private.write()` (schema não exposto pela API). Vista `audit_log_readable`.
  - `app_events` (utilização anónima por aparelho: `device_id` aleatório, `session_id`,
    `user_id` só se houver sessão — vem do token): escrito pela app em lotes via RPC
    `log_app_events` (anon pode chamar; valida nome do evento, tamanho, ~120/min por
    aparelho). Cliente: `src/services/analytics.ts` (`track`, `trackError`, `flush`);
    `AnalyticsTracker` em `app/_layout.tsx` (app.open/background/foreground, screen.view,
    app.error global). Eventos: favorite.add/remove, onboarding.complete, search(+result_open),
    share.start/done, club.tab, standings.division, home.filter, push.permission/register/pref,
    notification.received/open, login.attempt/success/failure(email tentado)/logout,
    collaborator.* (event_submit/queued/rejected, queue_sync, period, event_delete, lineup,
    result) e error.caught. **Consentimento**: aviso na 1.ª abertura (`ConsentPrompt`, Aceitar/Recusar); sem
    resposta ou com recusa nada é recolhido nem enviado (`track` ignora). Pode mudar-se
    no Perfil → Privacidade ("Ajudar a melhorar a app"). Retenção 180 dias (pg_cron). Vistas
    `app_events_daily`, `club_favorites_stats`.
  - `notification_log`: cada envio de push (destinatários, enviados, tokens inválidos, erro,
    duração), escrito pela Edge Function `send-goal-notification`. Retenção 365 dias.
  A hora (`at`) é a do servidor; o golo registado offline fica com a hora da sincronização.
- ✅ Fiabilidade das notificações (corrigido em 12/2026): o registo do token só corre depois
  de os favoritos serem lidos (antes registava lista vazia no arranque e, por corrida,
  apagava os clubes do aparelho → avisos perdidos ao acaso), corre em série
  (`inOrder`), usa os favoritos mais recentes (`setPushFavorites`) e repete-se a cada
  regresso a primeiro plano. Com a app aberta o sistema mostra TODAS as notificações; o
  banner do Realtime só aparece em aparelhos sem push ativo. A Edge Function repete
  falhas de rede (3x), usa ttl 1 h e guarda bilhetes (`push_tickets`); `pg_cron`
  (`recibos-notificacoes`, 5 em 5 min) pede os recibos e preenche
  `notification_log.delivered/delivery_errors`, apagando tokens `DeviceNotRegistered`.
  Para diagnosticar um aviso em falta: `notification_log` (recipients/sent/delivered).
- ✅ Permissão de notificações: pedida pelo sistema na 1.ª abertura (`FirstLaunchPush`,
  a seguir ao aviso de privacidade, uma só vez), sem janela própria. O canal Android é
  criado ANTES de pedir (obrigatório no Android 13+). Só `requestPushPermission` pede;
  `syncPushToken`/`getExpoPushToken` nunca pedem. No Perfil, "Não estás a receber
  notificações?" volta a pedir ou, se o sistema já não pergunta, abre as definições;
  `PushTokenSync` regista o aparelho ao voltar com a permissão dada.
- ✅ Página do jogo com separadores (`SegmentedTabs`): Resumo (acontecimentos), Onzes,
  Tabela (`MatchStandingsTab`: classificação da divisão com as duas equipas em
  destaque, só carrega ao abrir) e Local. Todos os cartões têm 16 de intervalo.
- ✅ Classificação (`StandingsTable`, usada em Competições e no jogo): faixa de cor à
  esquerda por zona (`src/utils/standingsZones.ts`): 1.ª Div. — 1.º sobe (verde), 2
  últimos descem (vermelho); 2.ª Div. (cada série) — 3 primeiros no apuramento de
  campeão (âmbar). Favoritos com fundo verde suave + estrela; legenda e aviso de que
  depende do regulamento. Se o regulamento mudar, é só editar `zoneFor`.
- ✅ `MatchCard`: jogo em direto com contorno vermelho + etiqueta "AO VIVO · min" com
  ponto a pulsar, mais espaço. (O Bruno recusou a barra de cores das equipas à
  esquerda — não repor.)
- ✅ Estados vazios (`EmptyState`) e esqueletos de carregamento (`Skeleton`,
  `MatchCardSkeleton`, `TableSkeleton`, `ClubRowSkeleton`, `TileGridSkeleton`) em vez de
  texto solto e rodinhas. Usar sempre estes componentes em listas novas.
- ✅ Painel do colaborador: só regista golos/cartões com o jogo começado e não
  terminado (RLS garante; admin isento, para o registo retroativo); lista com
  apagar (corrige o marcador via trigger); sobe com o teclado
  (`useKeyboardHeight`). Colaborador de qualquer das duas equipas regista eventos
  de ambas.
- ✅ Editar acontecimentos: lápis (ou toque na linha) na "Lista" do painel e no ecrã de
  corrigir resultado (tipo, equipa, minuto, jogador, penálti). Policy UPDATE com as mesmas
  regras/janela; só estas 5 colunas são alteráveis (grant por coluna); trigger
  `adjust_score_on_event_update` acerta o marcador se mudar equipa ou tipo; auditoria
  `event.update` (antes/depois).
- ✅ Notificações de acontecimentos: golo, autogolo e vermelho. **Amarelos não notificam**
  (nem banner na app). "Anular golo" (botão na Lista, só com o jogo a decorrer; RPC
  `annul_goal`) apaga e envia `GOAL_ANNULLED`; o caixote apaga sem avisar (num golo em
  direto pergunta "engano" ou "anulado"). Edições só notificam (`CORRECTION`) se mudarem
  o resultado ou um vermelho (aparece, desaparece ou muda de equipa); nome/minuto/penálti
  não. Só com o jogo a decorrer ou até 1 h depois; nunca no registo retroativo (o ecrã
  "Corrigir resultado" nunca notifica). Auditoria: `event.annul` distinto de `event.delete`.
- ✅ Jogador num acontecimento: `match_events.player_number` (1–99) + `player_name`. Em
  direto o painel NÃO pede o minuto (usa o relógio; mostra "Fica registado ao minuto X");
  o minuto só se edita na Lista e no "Corrigir resultado". Público vê o nome, ou "N.º 9"
  se só houver número (`src/utils/eventPlayer.ts`); quem gere vê "Nome (n.º 9)".
  Escrever o número preenche o nome a partir do onze da equipa escolhida (`autofillName`);
  nunca substitui um nome escrito à mão; número fora do onze (suplente) fica sem nome.
- ✅ Atualização automática (`src/hooks/useAutoRefresh.tsx`): o Realtime morre em segundo
  plano no Android, por isso os ecrãs com resultados atualizam ao ganhar foco, ao voltar
  à app (+2,5 s) e por polling (20 s com jogo em curso, 60 s sem), e têm "puxar para
  atualizar". `useLiveMatches` faz leituras leves (só jogos de ontem a amanhã/em curso) e
  aplica o payload do Realtime. (O minuto errado na 2.ª parte no Início era isto: dados
  da 1.ª parte desatualizados.) Ecrãs novos com resultados devem usar estes hooks.
- ✅ Ficha do clube e Favoritos: separadores Jogos (direto + agendados) /
  Resultados (`MatchTabs`).
- ✅ Quem pode corrigir: **admin sempre**; **colaborador só até 1 hora depois do
  fim do jogo** (`matches.finished_at`, hora do servidor, preenchida por
  `set_match_period('end_match')`). Jogos terminados à mão (sem `finished_at`)
  ficam só para o admin. Regra única em `collaborator_window_open()` usada pelas
  policies de `matches` (UPDATE), `match_events` e `match_lineups`, e em
  `admin_register_match_result`/`set_match_lineup`. No cliente:
  `src/utils/matchAccess.ts` (só decide o que mostrar). A página do jogo tem UM
  botão ("Painel do Colaborador", escondido ao colaborador passada a hora); o onze
  inicial e o registar/corrigir resultado abrem a partir de dentro do painel
  (e o ecrã de resultado também abre o onze). Os modais não se empilham: o
  painel fecha-se primeiro (`openFromPanel`).
- ✅ No ecrã de resultado o botão fixo de baixo é "Adicionar acontecimento";
  "Guardar" está no topo e fechar com alterações pede confirmação.
- ✅ Onze inicial: tabela `match_lineups` (número e/ou nome por jogador, máx.
  11 por equipa, número único por equipa) + RPC `set_match_lineup` que
  substitui o onze de UMA equipa. Colaborador de qualquer das duas equipas (ou
  admin) edita ambas; o editor (`LineupEditorModal`) só grava as equipas
  alteradas. Mostrado em `LineupCard` na página do jogo, casa à esquerda e
  visitante à direita; leitura pública e em tempo real.
- ✅ Notificações push de golos: Edge Function `send-goal-notification` +
  trigger `notify_on_goal_event` (via `pg_net`) + tabela `push_tokens` (RLS
  sem SELECT público) + registo do token em `src/services/pushNotifications.ts`,
  ligado ao switch "Golos em Direto" do Perfil e aos favoritos. Só funciona
  em build real (Expo Go não tem os módulos nativos). Falta o Bruno gerar a
  credencial FCM V1 e ligá-la no EAS (`eas credentials`) antes da próxima
  build Android — sem isso o token nem chega a ser gerado.

## Terminologia: "Colaborador"

O papel de quem gere os jogos de um clube chama-se **Colaborador** em toda a app e no
código (pode ser um delegado do clube ou um adepto assíduo a quem o Bruno decida dar
acesso). Na base de dados: `profiles.role = 'collaborator'`,
`profiles.collaborator_club_id`, função `collaborator_window_open()`, policies
"Colaboradores ..."; na app: rota `colaborador-login`, `ColaboradorPanelModal`,
eventos `collaborator.*`. Migrações antigas ainda mostram os nomes anteriores
(delegado / club_moderator). No Perfil, o cartão da conta só aparece com sessão iniciada.

## Stack técnica

- **Expo SDK 57** (`expo@^57.0.0`), **React Native 0.86.3**, **React 19.2.3**
- **expo-router ~57.0.20** — routing baseado em ficheiros, usa
  `@react-navigation/native-stack` por baixo (via
  `expo-router/build/react-navigation/...`)
- **Supabase** (`@supabase/supabase-js`) — Postgres + Auth + Realtime +
  Storage
- **react-native-reanimated 4.5.1** + **react-native-worklets 0.10.1** —
  configurados automaticamente pelo `babel-preset-expo`, **não há
  `babel.config.js` customizado no projeto** (confirmado a ler
  `node_modules/babel-preset-expo/build/configs/expo.js`)
- **react-native-gesture-handler ~2.32.0** — **atenção à versão**: o Expo Go
  da SDK 57 só tem o módulo nativo da série 2.x embutido. Se aparecer o erro
  `installUIRuntimeBindings ... undefined is not a function` ou
  `setGestureHandlerConfig ... undefined is not a function`, é sinal de que
  alguma dependência puxou a v3.x por baixo — corrigir com
  `npx expo install react-native-gesture-handler` (não fazer upgrade manual
  para v3 enquanto se testar em Expo Go nesta SDK).
- **react-native-svg** — usado para o marcador LED e as texturas de fundo
- **expo-image** — cache/fallback dos emblemas dos clubes
- **expo-haptics** — feedback tátil calibrado (selectionAsync nos
  separadores/filtros, impactAsync Light na navegação, notificationAsync
  Success no registo de golo)
- **@react-native-async-storage/async-storage** — fila offline de eventos e
  preferências locais (favoritos, onboarding concluído)
- **TypeScript** — `npx tsc --noEmit` é o método principal de validação (não
  há testes automatizados no projeto). Há **um erro pré-existente e
  irrelevante** em `components/ExternalLink.tsx` (ficheiro de template do
  Expo, não usado em lado nenhum) — é normal continuar a aparecer, não
  perder tempo com ele.

## Como correr

```bash
npm install
npx expo start
```

Desenvolvimento: **Expo Go** num telemóvel real, PC Windows. O terminal é o
**Windows PowerShell 5.1** — não aceita `&&`, dar comandos um por linha.

Build real (APK Android interno):

```powershell
eas build --profile preview --platform android
```

**Armadilha do `.env`**: está no `.gitignore`, por isso o EAS não o envia e a
app crasha ao abrir (`createClient` recebe `undefined`). As variáveis foram
enviadas com `eas env:push preview --path .env`; se mudarem, repetir e fazer
nova build (entram na compilação). iOS exigiria conta Apple Developer paga.

Ambiente `.env` já preenchido com `EXPO_PUBLIC_SUPABASE_URL` e
`EXPO_PUBLIC_SUPABASE_ANON_KEY` reais — não commitar chaves novas sem
confirmar com o Bruno.

## Estrutura de pastas

```
app/
  (tabs)/            — 5 separadores: Início, Competições, Favoritos, Clubes, Perfil
    _layout.tsx      — configuração do Tabs (cores, ícones, sceneStyle)
    index.tsx        — Início: carrossel de favoritos + lista "Jogos do Distrito"
    competitions.tsx — tabela de classificação por divisão
    favorites.tsx    — clubes favoritos + jogos desses clubes
    clubs.tsx        — lista de todos os clubes
    profile.tsx       — sessão/role do utilizador autenticado
  (onboarding)/
    _layout.tsx      — stack próprio (sem header) para a seleção de clubes
    select-clubs.tsx — ecrã de primeira utilização, escolher clubes favoritos
  match/[id].tsx     — página de detalhe de um jogo
  club/[id].tsx      — ficha de um clube
  colaborador-login.tsx — login modal para colaboradores de clube
  _layout.tsx        — root layout: Stack principal, providers, watchers globais
src/
  components/        — componentes reutilizáveis (ver secção própria)
  constants/theme.ts — paleta de cores da identidade visual
  context/           — AuthContext, FavoritesContext
  hooks/             — useClubs, useLiveMatches, useStandings, useSwipeableTabs
  services/          — supabase client, clubs.ts (mapClub), matchActions.ts, notifications.ts
  types/index.ts     — tipos Club e Match
  utils/             — dateFormat.ts, matchTransitionOrigin.ts
assets/images/textures/ — grass-background.jpg e floodlights.jpg (fotos reais
                           fornecidas pelo Bruno, usadas como texturas de fundo)
```

## Supabase

- Projeto: `santarem-score`, id **`egqxbstoyxsphmkvlptc`**, org
  `ygsbzdasgxmnfldkrzae`, região `eu-central-1`.
- Tabelas (todas com RLS **ativo**): `profiles`, `clubs` (42 linhas),
  `matches` (16 linhas, dados de teste), `match_events` (5 linhas),
  `push_tokens` (0 linhas, ainda não usada — notificações push por
  implementar).
- View `standings` — calcula classificação a partir de `matches` (pontos,
  vitórias, empates, derrotas, golos marcados/sofridos, diferença).
- `profiles.role` é um enum (`user` | `collaborator` | `admin`).
  `collaborator` tem `collaborator_club_id` a apontar para o clube que pode
  gerir. A conta `brunoferreiragarcia2005@gmail.com` está promovida a
  **admin**.
- Políticas RLS relevantes:
  - `matches`: SELECT público (`Jogos Leitura Pública`); UPDATE só para
    `admin` ou para o `collaborator` do clube em causa (`Colaboradores podem
    atualizar os seus jogos`).
  - `match_events`: SELECT público (`Eventos Leitura Pública`); INSERT só
    para `authenticated` (`Colaboradores podem registar eventos dos seus
    jogos`).
  - Antes desta ligação ao Supabase, RLS estava **desativado** em `matches`/
    `match_events`/`push_tokens` — foi uma falha de segurança real que foi
    corrigida (ver Histórico).
- `matches`: `competition` usa os valores `1.ª Divisão Distrital`,
  `2.ª Divisão Série A`, `2.ª Divisão Série B` (o filtro do Início faz
  `includes('2.ª Divisão Série A')`, por isso não alterar sem mexer lá).
  `round` = `Jornada N` (1.ª Div. 1–30; 2.ª Div. 1–26, com 13 clubes por
  série). Índice único `(competition, home_club_id, away_club_id)`. Datas em
  UTC, convertidas de `Europe/Lisbon` na importação.
- `admin_register_match_result(match_id, home, away, events jsonb)` —
  `SECURITY INVOKER` (RLS garante admin), apaga os eventos do jogo, insere os
  novos, e depois força o resultado e `status='finished'`. Isto é necessário
  porque o trigger `update_match_score_on_event` soma +1 por golo: sem o
  UPDATE final, resultado + marcadores contavam a dobrar. Liga a flag
  `app.retroactive` para o `notify_on_goal_event` não gerar alertas de golos
  antigos. Existe política DELETE de admin em `match_events` para isto.
- Edge Function `send-goal-notification` (só existe no projeto remoto, não
  há pasta local) — recebe o evento (`match_id, club_id, minute, player_name,
  event_type, is_penalty`; para MATCH_START/MATCH_END só `match_id` e
  `event_type`), lê o jogo (marcador + nomes) e notifica **quem segue
  qualquer das duas equipas** do jogo e tem essa categoria ligada (golo,
  autogolo, amarelo, vermelho, início, fim), não só o clube do evento.
  Com a app aberta o handler suprime o push do sistema nos golos/cartões
  (há banner próprio) mas mostra início/fim. Duas consultas a `push_tokens` (uma
  por clube) com dedupe por token — `.or()` com JSON é frágil. Limpa tokens
  `DeviceNotRegistered`. `verify_jwt=true`; o trigger usa a chave anon.
  O `RealtimeGoalWatcher` (banner com a app aberta) segue a mesma regra e
  ignora jogos já `finished` (registo retroativo não é "direto").
- `set_match_period(match_id, action)` (`start_first_half`, `end_first_half`,
  `start_second_half`, `end_match`) — SECURITY INVOKER, valida a máquina de
  estados; se o RLS impedir o UPDATE levanta "Sem permissão". Trigger
  `revert_score_on_event_delete` desfaz o marcador ao apagar um golo (ignorado
  no registo retroativo). `register_push_token`/`unregister_push_token` são
  SECURITY DEFINER chamáveis por anon **de propósito** (avisos do advisor
  esperados).
- Triggers/funções: `update_match_score_on_event` (recalcula `home_score`/
  `away_score` quando se insere um `match_event` do tipo GOAL/OWN_GOAL —
  usado nos dados de teste), `notify_on_goal_event`, `handle_new_user`.

### Avisos de segurança

Resolvidos na migração `corrigir_avisos_seguranca`: `standings` passou a
`security_invoker`; `search_path` fixo nas 3 funções de trigger; `EXECUTE`
retirado a `anon`/`authenticated`/`public` nas 4 funções `SECURITY DEFINER`
(triggers continuam a funcionar — o Postgres não verifica `EXECUTE` ao
disparar um trigger). `push_tokens` não tem nenhuma política para anon/
authenticated (RLS bloqueia leitura e escrita direta): o cliente escreve só
via `register_push_token` / `unregister_push_token` (SECURITY DEFINER,
valida o formato do token); só a Edge Function (service role) lê a tabela.
Lição: um `upsert` direto falha com 42501 sem política de SELECT (o
`ON CONFLICT DO UPDATE` exige-a), por isso não usar `.upsert()` aqui.

Ainda por resolver:
1. **WARN** — proteção contra passwords comprometidas desativada (só no
   dashboard: Auth → Providers → Email; pode exigir plano Pro).
2. **WARN** — extensão `pg_net` registada no schema `public` (deveria estar
   noutro schema). `ALTER EXTENSION ... SET SCHEMA` não é suportado por esta
   extensão; as suas funções já vivem em `net.*`, não em `public.*` — risco
   real baixo, fica por resolver.

## Sistema de tema / identidade visual

Ficheiro: `src/constants/theme.ts`. Motivação: o Bruno pediu explicitamente
para fugir ao "verde elétrico genérico de app corporativa" e ao preto/branco
puro típico de templates de IA. A paleta atual:

- **Verde floresta** (`brand.forest #2f6b4a`, `forestDeep #1f4d36`) —
  identidade principal, não neon.
- **Âmbar/laranja queimado** (`brand.amber #f59e0b`, `amberDeep #d97706`) —
  inspirado em marcadores de estádio vintage, usado nos dígitos LED e em
  destaques.
- **Vermelho** (`brand.red #dc2626`) — "AO VIVO", cartões vermelhos.
- **Aço escovado / grafite** (`brand.steel`, `steelDark`) — molduras,
  separadores.
- **Dark mode**: grafite asfalto orgânico (`#1a1b1e` base, `#202226`
  superfície) — propositadamente **não** preto puro.
- **Light mode**: cimento/pedra clara (`#eef0f2` base) — propositadamente
  **não** branco genérico.

Estas cores de fundo (`#1a1b1e` / `#eef0f2`) também têm de estar sincronizadas
em **três sítios diferentes** do React Navigation, ou volta o "flash branco"
(ver Histórico — foi uma dor de cabeça grande nesta conversa):
1. `app/_layout.tsx` — `screenOptions.contentStyle` do Stack raiz +
   `headerStyle`/`contentStyle` de cada `Stack.Screen` com `headerShown:true`.
2. `app/(tabs)/_layout.tsx` — `screenOptions.sceneStyle` do `<Tabs>` (é
   `sceneStyle`, **não** `sceneContainerStyle`, nesta versão de
   `@react-navigation/bottom-tabs` vendorizada pelo expo-router).
3. `app/(onboarding)/_layout.tsx` — `screenOptions.contentStyle` do Stack
   próprio da seleção de clubes.

Componentes visuais de marca:
- `src/components/ScoreDisplay.tsx` — o resultado (variantes `small` no `MatchCard` e
  `large` em `match/[id].tsx`). O antigo placar LED foi removido a pedido do Bruno.
- `src/components/StadiumTexture.tsx` — camada de fundo com fotografias reais
  fornecidas pelo Bruno (`assets/images/textures/grass-background.jpg` e
  `floodlights.jpg`), opacidade baixa (8-12%) + brilho de holofote em SVG
  por cima. Variante `grass` no Início, `floodlights` na página do jogo.
- `src/components/RegisterResultModal.tsx` — modal de registo retroativo
  (admin): resultado final + acontecimentos opcionais; valida que os golos
  listados não excedem o resultado.
- `src/utils/matchGroups.ts` — agrupa jogos por jornada (ou por semana em
  "Todas") para o seletor ‹ Jornada N › do Início; abre na jornada atual.
- `src/components/ClubBadge.tsx` — emblema do clube com fallback para
  iniciais + cor primária quando não há `badgeUrl` ou a imagem falha.

## Transições e animações (ler com atenção antes de mexer)

Esta foi a parte mais discutida e mais delicada da conversa. Resumo das
decisões e porquês:

### Porque NÃO se usa `sharedTransitionTag` do reanimated

O pedido inicial do Bruno era um efeito tipo "shared element transition": ao
tocar num jogo na lista, o placar e os dois emblemas "voam" da posição onde
estavam até à posição final na página do jogo. A abordagem óbvia seria
`react-native-reanimated`'s `sharedTransitionTag`/`SharedTransition` — mas
isso **não é fiável com o native-stack do expo-router** e, mais importante,
**o Bruno recusou explicitamente qualquer solução que sacrificasse o gesto
nativo de deslizar para trás (swipe-back) no iOS** — cito: "os utilizadores
estão habituados a isso e não vale a pena estragar". Portanto:
**NUNCA introduzir `sharedTransitionTag` ou `Shared Element Transitions**
nesta navegação sem voltar a discutir isto primeiro.**

### A solução: técnica FLIP (First-Last-Invert-Play), proposta pelo próprio Bruno

Em vez de shared transitions:
1. No `MatchCard` (`src/components/MatchCard.tsx`), ao tocar num jogo,
   medem-se as posições absolutas no ecrã do placar e dos dois emblemas via
   `View.measureInWindow()` (precisa de `collapsable={false}` nas Views
   medidas, especialmente no Android).
2. Essas posições (+ o próprio objeto `Match`, para arranque instantâneo —
   ver abaixo) são guardadas num singleton simples em
   `src/utils/matchTransitionOrigin.ts` (`setMatchTransitionOrigin` /
   `consumeMatchTransitionOrigin` — consumido uma única vez, à entrada do
   ecrã de destino).
3. Em `app/match/[id].tsx`, o placar grande e os dois emblemas são embrulhados
   em `src/components/FlyInFromOrigin.tsx`: este componente mede a sua
   própria posição final, calcula o delta em relação à origem guardada,
   coloca-se instantaneamente nessa origem (invisível, opacity 0), e anima
   com `withSpring` até à posição/opacidade finais.

Isto dá a mesma sensação de "continuidade" sem tocar na navegação nativa —
o gesto de voltar atrás continua 100% nativo.

### Porque a página do jogo arranca já com dados (sem spinner de página inteira)

Descoberta importante: o **spinner de carregamento a bloquear a página toda**
(enquanto se ia buscar os dados do jogo outra vez ao Supabase) estava a
**atrasar e a desfazer** o efeito da animação FLIP — a animação só começava
depois do spinner desaparecer, dessincronizada do toque do utilizador. Fix:
o `MatchTransitionOrigin` também carrega uma cópia do objeto `Match` inteiro
(`initialMatch`), e `match/[id].tsx` usa-o como estado inicial (`useState`)
em vez de `null` — a página desenha-se logo com os dados que já existiam na
lista, e o `fetchMatchData()` em segundo plano só atualiza silenciosamente se
algo tiver mudado. **Este padrão (arrancar com dados já conhecidos em vez de
mostrar spinner) deve ser considerado sempre que se navegar para um ecrã de
detalhe a partir de uma lista que já tem os dados.**

### Porque a transição nativa do ecrã do jogo é `animation: 'none'`

Foi tentado `animation: 'fade'` primeiro, mas isso causava um **flash branco**
visível ao entrar na página (o cross-dissolve nativo do `react-native-
screens` mostrava branco por trás durante a dissolução) e competia com a
animação FLIP. A solução final: `animation: 'none'` no `Stack.Screen` de
`match/[id]` em `app/_layout.tsx` — zero animação nativa, a única animação
visível é a nossa (FLIP). O gesto de deslizar para trás mantém-se
inteiramente funcional mesmo com `animation: 'none'`.

### A saga do "flash branco" — causas reais encontradas (por ordem cronológica)

Este bug teve **três causas diferentes**, uma de cada vez, e foi preciso
resolver as três:

1. `animation: 'fade'` no Stack.Screen de `match/[id]` → resolvido mudando
   para `animation: 'none'` (ver acima).
2. `sceneStyle` em falta no `<Tabs>` (`app/(tabs)/_layout.tsx`) — o
   contentor de cada separador tinha fundo branco por omissão do
   `react-native-screens`, visível por um instante ao voltar atrás de
   qualquer ecrã que reentra no Tabs (jogo, seleção de clubes, etc.).
3. `contentStyle` em falta no Stack do `(onboarding)` (usado pela seleção de
   clubes) — mesmo problema, stack diferente.

**Lição para o futuro**: sempre que se adicionar um novo Stack ou Tab
navigator neste projeto, definir logo `contentStyle`/`sceneStyle` a
acompanhar o tema (`#1a1b1e` dark / `#eef0f2` light), para não reintroduzir
este bug num sítio novo.

## Gesto de arrastar entre divisões/competições (swipe)

`src/hooks/useSwipeableTabs.ts` — hook reutilizável usado em:
- `app/(tabs)/index.tsx` — arrastar sobre a lista "Jogos do Distrito" percorre
  `COMPETITIONS_FILTER` de forma circular.
- `app/(tabs)/competitions.tsx` — arrastar sobre a tabela de classificação
  percorre `DIVISIONS` de forma circular.

Decisões de design (a pedido explícito do Bruno, depois de uma primeira
versão considerada pouco fluida):
- Segue o dedo quase 1:1 (fator de resistência 0.7), não uma "elástica"
  pesada.
- **Troca o conteúdo assim que uma pequena distância é ultrapassada
  (`TRIGGER_DISTANCE = 18`), ainda a meio do gesto** — não espera pelo fim
  do arrastar (`onEnd`). Isto foi um pedido explícito: "ao começar o swiping
  já devia aparecer os jogos da divisão seguinte, e não só quando acabar".
- Um pequeno esbatimento de opacidade (`withSequence`) disfarça a troca
  instantânea dos dados por baixo.
- Usa `activeOffsetX`/`failOffsetY` do `Gesture.Pan()` para não interferir
  com o scroll vertical do `ScrollView` à volta.
- Em `competitions.tsx`, as classificações **das 3 divisões são todas
  pré-carregadas de uma vez** (`fetchAllStandings`, `Promise.all`) para trocar
  de divisão a meio do gesto ser instantâneo, sem esperar por um novo pedido
  ao Supabase.

**Armadilha já apanhada**: `react-native-gesture-handler` tem de ficar na
**v2.32.x**, não v3.x, porque o Expo Go da SDK 57 só embute o módulo nativo
da série 2. Uma dependência transitiva já puxou a v3 uma vez por baixo e
partiu tudo com `installUIRuntimeBindings is not a function` — se isto
voltar a acontecer, correr `npx expo install react-native-gesture-handler`
(nunca fazer upgrade manual para v3 sem testar bem em Expo Go primeiro, ou
sem migrar para uma dev build).

## Git

O repositório local tinha `user.name/email` no `.git/config` com o Gmail do
Bruno, que **não** está associado à conta GitHub `brunogarcia25941`, por isso
os commits apareciam como "Bruno Garcia" sem ligação à conta. Passou a usar o
endereço noreply da conta (`188444927+brunogarcia25941@users.noreply.github.com`),
que liga sempre ao utilizador. Commits anteriores (até `95b96e0`) mantêm o
email antigo.

**Fluxo de branches** (decisão do Bruno): trabalha-se sempre na `develop`
(`git push origin develop`). A `main` só avança quando uma atualização está pronta a ser
lançada (`git push origin develop:main`, sem squash), e só quando o Bruno o pedir. O
gráfico de contribuições do GitHub só conta commits que chegaram à `main`, por isso os da
`develop` aparecem nessa altura (nos dias em que foram feitos).

## Convenções de código

- Comentários no código em **português**, explicando o "porquê", não só o
  "o quê" (segue o estilo já usado em `matchTransitionOrigin.ts`,
  `FlyInFromOrigin.tsx`, `useSwipeableTabs.ts`).
- Cores em hexadecimal direto espalhadas nalguns componentes mais antigos
  (`#2f6b4a`, `#1a1b1e`, etc.) — idealmente migrar tudo para
  `src/constants/theme.ts`, mas isso é trabalho ainda por fazer, não uma
  convenção a seguir para código novo (código novo deve importar de
  `theme.ts` quando possível).
- `mapClub()` em `src/services/clubs.ts` é o único sítio que deve converter
  snake_case (Supabase) → camelCase (`Club` type) — não duplicar essa lógica.
- Validação: sempre correr `npx tsc --noEmit` depois de alterações
  (ignorar o erro pré-existente do `ExternalLink.tsx`). Não há testes
  automatizados nem CI configurado.

## Limitações conhecidas / decisões em aberto

- Resultados registados até 08/12/2026 (J1–J12 da 1.ª Divisão, J1–J8 das Séries A e B
  da 2.ª), copiados dos quadros da AF Santarém; 188 jogos terminados. Os copiados dos
  quadros não têm `finished_at` (só o admin os corrige). Para atualizar: comparar primeiro
  em leitura e gravar com `set_config('app.retroactive','on',true)` (sem notificações). Adiados com nova data: Tomar–Vasco Gama e
  Torres Novas–Ouriquense (31/01/2027 15:00), Rebocho–Benavente (31/01/2027 15:00),
  Ouriense–Coruchense (14/03/2027 16:00). Mocarriense–Mação realizou-se a 23/09.
- Contas de colaboradores geridas na Zona Admin da app; só há uma conta admin (a do
  Bruno, promovida por SQL).
- Avisos de segurança do Supabase por resolver (ver secção própria) — não
  urgentes mas relevantes antes de um lançamento público.

## Sobre esta conversa (Cowork) e a mudança para Claude Code

Este ficheiro foi criado precisamente porque o Bruno vai passar a trabalhar
com o Claude Code (CLI, a correr localmente na máquina dele) em vez desta
sessão Cowork, à procura de mais rapidez (sem a "ponte" para o dispositivo)
e para poder fazer `git push` diretamente (nesta sessão Cowork isso estava
bloqueado pelo proxy do sandbox — o Bruno teve sempre de fazer push
manualmente). O histórico de commits em `git log` já tem mensagens bastante
detalhadas sobre o raciocínio de cada mudança — vale a pena consultá-lo para
mais contexto além deste ficheiro.

Estilo de trabalho que resultou bem nesta conversa e que vale a pena manter:
- Explicar sempre o "porquê" de um bug antes de o corrigir, não só aplicar
  a correção.
- Validar sempre com `npx tsc --noEmit` antes de dar uma alteração como
  terminada.
- Fazer commits frequentes e descritivos (em português, a explicar o
  raciocínio), um por cada conjunto coerente de alterações.
- O Bruno testa sempre em dispositivo real via Expo Go e reporta o que vê —
  espera-se esse ciclo de "muda → testa → reporta" continuar.

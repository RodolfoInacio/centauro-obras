# CLAUDE.md — Gestão de Obras · Centauro Esquadrias

## O que é

App web interno para acompanhar obras de esquadrias de alumínio e vidro: importa o orçamento em
PDF, controla itens/etapas/equipes, distribui obra × equipe no calendário e imprime a O.S. dali,
mantém um mural de lembretes ao lado do calendário, registra o diário de obra de cada dia (com
foto marcada à mão), monta cronograma estilo MS Project,
acompanha o financeiro por obra (recebido, a receber, compras por categoria) e controla o
estoque (entrada/saída com documento numerado, etiqueta com QR e código de barras).
Uso interno do escritório — sem cadastro público, login criado manualmente no Supabase.
Produção: <https://obras.centauroesquadrias.com.br>

## Stack (versões instaladas, conferidas em node_modules)

| Peça | Versão |
|---|---|
| React / React DOM | 19.2.7 |
| Vite | 8.0.16 (`@vitejs/plugin-react` 6.0.2) |
| Supabase JS | 2.108.2 (Postgres + Auth + Storage) |
| Edge Function | Deno, na infra do Supabase |
| Hospedagem | GitHub Pages (domínio próprio via `public/CNAME`) |

Sem framework de teste, sem linter, sem router, sem lib de gráfico, sem lib de UI. Estilo é
`style={{}}` inline em tudo. As únicas libs além de React/Supabase são `qrcode` e `jsbarcode`, só
para as etiquetas do estoque, carregadas com `import()` na tela de etiquetas (chunk próprio).

## Estrutura

```
src/
  App.jsx          ~4.750 linhas — quase todos os componentes e telas.
  rotas.js         view ↔ URL (hash) + histórico do navegador; lerSessao/useEstadoSessao para filtros.
  MedicaoItem.jsx  Medição (plano de corte) do item: modelo (normMedicao, medicaoCompleta) e o cartão.
  MedicaoPrint.jsx Folha "Ordem de Medição" (preenchida ou em branco), no desenho da do wvetro.
  regrasEtapas.js  Trava das etapas do item em obra nova (medição → compra → produção → …).
  avisos.js        Regras da Central de avisos (função pura avisosDaObra).
  CentralAvisos.jsx  Tela macro: obra × área (itens, documentos, cadastro, prazos, orçar, comprar…).
  calculos.js      Derivados puros da obra: ETAPAS/PESOS, itemPercentual, finObra/finTotais, agruparObras.
  graficos.jsx     Gráficos em SVG (barras, empilhadas, colunas, rosca, barra-parte, KPI) com paleta validada.
  Relatorios.jsx   Lista de relatórios + as folhas A4 (avisos, obras em andamento, compras, agenda, financeiro).
  api.js           CRUD do Supabase (obras, equipes, agenda, cronogramas, lembretes, diários) + upload das fotos
                   + estoque (leituras paginadas e as chamadas RPC de lançamento/estorno).
  supabase.js      Cria o client a partir das env vars.
  cronograma.js    Motor de agendamento do Cronograma (dias úteis, dependências) + planejado × realizado.
  planejamento.js  Tudo que deriva do cronograma: datas dos itens, calendário planejado (agendaEfetiva),
                   choques de equipe, diários pendentes, atraso projetado e os avisos dessas áreas.
  CronogramaPrint.jsx  Folha impressa do cronograma (A4 paisagem, versão cliente/interna, nível de detalhe).
  EscalaTempo.jsx  Linha do tempo com zoom (ano → hora) dos dois Gantt: `useEscalaTempo`, `ControleZoom`,
                   `CabecalhoTempo` e `FundoTempo` (só desenham o trecho visível).
  PainelCronograma.jsx  Painel da obra embaixo do micro em tela cheia: planejado × realizado (curva e por fase),
                   próximas/atrasadas, cliente, valores, itens, diário, equipes, avisos e atalhos.
  agrupamento.js   Chave de agrupamento de obras por cliente (usada pelo App e pelo Diário).
  Modal.jsx        Modal genérico com backdrop.
  PainelLembretes.jsx  Mural de lembretes da coluna direita do calendário.
  ComprasObra.jsx  Compras por categoria da obra: modelo (normCompras), totais e a tela.
  DiarioObra.jsx   Diário de Obras: escolha da obra, caderno, editor do dia e folha impressa.
  FotoMarkup.jsx   Rabisco sobre a foto (seta/caneta/retângulo/texto) + campo de assinatura.
  Estoque.jsx      Estoque: lista, ficha do item, lançar documento, documentos, bloco da obra e as
                   duas folhas impressas (documento e etiquetas).
  Sigilo.jsx       Oculta os valores em R$ do app inteiro até a senha: provider (em main.jsx),
                   <Dinheiro>, <Oculto> e o botão do olho.
  Configuracoes.jsx ⚙️ Configurações (senha): padrões, ConfigProvider/useConfig (em main.jsx) e a tela.
  CadastroObra.jsx Campos do cadastro do cliente (o que era a descrição do cartão do Trello).
  AnexosObra.jsx   Anexos da obra: bucket privado, categoria, capa, lixeira, envio múltiplo.
  LeituraIA.jsx    "✨ Ler com IA" de um anexo: chama a function e mostra a conferência antes de aplicar.
  ComentariosObra.jsx  Coluna de comentários e atividade da obra + autor lembrado no navegador + @menção.
  Comunicacao.jsx  Pessoas (profiles), 🔔 notificações de @menção, ✉️ chat (Geral + conversa direta),
                   provider com Realtime, campo de texto com @ e a tela de Mensagens (com seletor de emoji).
  Figurinhas.jsx   Pacote fixo de figurinhas do chat (SVG): vão como o texto "[fig:<id>]" e a bolha desenha.
                   Nunca reaproveitar um id para outro desenho — as mensagens já enviadas mudariam.
  OrcamentoLivre.jsx  🧾 Orçamentos livres (fora do Wvetro): modelo, lista, editor, cálculo por vãos e a folha A4 com a marca.
  AprovacoesCompra.jsx  ✅ Aprovações de compra: os pedidos de todas as obras, orçamentos lado a lado, aprovar/recusar.
  Financeiro.jsx   💰 Financeiro: painel (KPIs, a receber, recebimentos, por obra, sem financeiro), ficha da obra,
                   popup do contrato (gerar/renegociar parcelas) e popup de baixa (com comprovante/NF).
  recebimentos.js  Modelo puro do financeiro: normContratoFin, gerarParcelas, situacaoContrato (saldo/situação
                   por parcela), encargosSugeridos, espelho na obra (camposEspelho, vencidoDoResumo).
                   Não pode se chamar financeiro.js: no Windows colide com Financeiro.jsx no import.
  caixaAlta.js     Ouvinte global que converte para maiúscula os campos dentro de `data-caixa-alta`.
  ArquivoObras.jsx Arquivar → Excluídas → exclusão definitiva: modelo (`obra.arquivo`), botões da obra e as duas pastas.
  NovoContrato.jsx Popup "+ Novo cliente / contrato" (cliente novo ou contrato de obra existente; `inicial` = conversão).
  Portaria.jsx     Por fora de tudo (main.jsx): login de cliente abre o portal, o resto abre o sistema; tela de entrada do `?portal`.
  PortalCliente.jsx  🌐 Portal do cliente (celular primeiro): Resumo (KPIs, curva planejado×realizado, rosca),
                   Cronograma em acordeão, Fotos do diário, Itens + documentos, Conversa. `derivarPortal` calcula tudo.
  PortalConversa.jsx Conversa cliente × Centauro (bolhas, sugestão de data, Realtime) + popup `SugerirData` + `Folha`.
  PortalObra.jsx   Seção "🌐 Portal do cliente" da obra (equipe): acessos (criar/nova senha/bloquear), conversa,
                   aprovar sugestão (`aplicarSugestao` escreve na tarefa) e "👁 Ver como o cliente".
  Comercial.jsx    💼 Comercial: negociações (prospecção → orçamento → negociação → obra/declinada), modelo,
                   `useNegociacoes` (carga + gravação com trava de versão), painel, quadro por etapa, ficha e popups.
  index.css        CSS global mínimo.
  assets/          Logos.
supabase/
  schema.sql                 Tabelas base + RLS + bucket de Storage.
  migration_ordens.sql       Tabela `ordens` — histórica, sem tela (ver Decisões).
  migration_cronogramas.sql  Tabela `cronogramas` (rodar separado).
  migration_agenda.sql       Tabela `agenda` — serviços do dia (rodar separado).
  migration_equipes_arquivada.sql  Coluna `equipes.arquivada` (rodar separado).
  migration_lembretes.sql    Tabela `lembretes` (rodar separado).
  migration_lembretes_ordem_bigint.sql  Conserta `lembretes.ordem` int → bigint (rodar separado).
  migration_diario.sql       Tabela `diarios` + bucket `diario` (rodar separado).
  migration_estoque.sql      Estoque: tabelas, view de saldo, triggers de imutabilidade e RPCs (rodar separado).
  migration_ficha_obra.sql   Histórico de versões da obra, trigger anti-DELETE em obras, `obra_anexos`,
                             `obra_comentarios` e bucket privado `obras` (rodar separado).
  migration_configuracoes.sql  Tabela `configuracoes` (uma linha 'geral') — rodar separado.
  migration_orcamentos.sql   Tabela `orcamentos` (orçamentos livres, único em `numero`) — rodar separado.
  migration_mensagens.sql    `obra_comentarios.mencoes`, `notificacoes`, `mensagens`, `mensagens_lidas`,
                             RPC `resumo_mensagens` e Realtime — rodar separado, depois da ficha_obra.
  migration_acessos_compras.sql  `profiles.acessos/master/email/whatsapp`, trava `profiles_guarda`, tipos de
                             notificação de compra + `dados`, RPC `notificar_compra` — rodar depois da de mensagens.
  migration_whatsapp.sql     `pg_net` + gatilho em `notificacoes` que chama `whatsapp-notificar`, e o log
                             `whatsapp_envios` — rodar depois da de acessos (precisa do segredo no Vault).
  migration_exclusao_obras.sql  `obras_excluidas` + RPC `obra_excluir_definitivo` (senha) — rodar separado, depois da ficha_obra.
  migration_comercial.sql    `negociacoes` (anti-DELETE), tipos `comercial_*` em `notificacoes` e RPC `notificar_comercial`
                             — rodar depois da de acessos. Acessos novos: `comercial`, `orcamentista`.
  migration_comercial_excluir.sql  `negociacoes_excluidas` (imutável) + RPC `negociacao_excluir` (só master,
                             só declinada) + trigger que não deixa reusar número excluído — rodar depois da comercial.
  migration_financeiro.sql   `fin_contratos` (trava de versão) + `fin_baixas` (imutável, estorno), RLS de escrita
                             pelo acesso `financeiro`/master, categoria `nota_fiscal` em `obra_anexos` — rodar
                             depois da de acessos e da ficha_obra.
  migration_portal.sql       Portal do cliente: papel `cliente` pelo app_metadata, `is_cliente_da`, `obra_anexos.portal`,
                             `portal_mensagens` + `portal_lidas`, RPCs `portal_obra`/`portal_minhas_obras`/`portal_decidir`/
                             `portal_resumo`, tipo `portal_mensagem` no 🔔, escrita dos buckets públicos só admin — rodar
                             depois da de acessos, mensagens, comercial e financeiro.
  seed_portal_3048_teste.sql Obra de teste `3048_teste` (proposta 3048, 16 itens) — rodar uma vez.
  functions/portal-cliente/  Edge Function dos logins de cliente (criar, nova senha, bloquear, listar) e do download de anexo liberado.
  functions/parse-obra-pdf/  Edge Function que chama a IA para ler o PDF do orçamento.
  functions/whatsapp-notificar/  Edge Function que manda o aviso do 🔔 pelo WhatsApp (Evolution API v2).
  functions/analisar-documento/  Edge Function que lê um anexo (contrato, comprovante, NF, orçamento de fornecedor).
  SETUP.md                   Passo a passo de criação do projeto Supabase.
docs/
  integracao-erp.md      Spec completa da integração com o ERP (uso interno).
  integracao-erp-ti.md   Versão enxuta, para enviar ao dev do ERP.
public/CNAME       Domínio do GitHub Pages.
seed_supabase.mjs  Migração única inicial (roda local, usa service_role).
```

**Órfãos do template Vite — não são importados por ninguém**: `src/counter.ts`, `src/main.ts`,
`src/style.css`. `main.ts` importa os outros dois, mas `index.html` carrega só `src/main.jsx`.
Podem ser apagados.

## Rodar

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # gera dist/
npm run preview  # serve o dist/
```

Precisa de um `.env` na raiz (copie de `.env.example`). **Não há testes** — nenhum framework
instalado, nenhum arquivo de teste. Verificação é `npm run build` + conferir no navegador.

## Deploy

Automático: **push na `main`** dispara `.github/workflows/deploy.yml`.
- job `build` → `npm ci` + `npm run build` (injeta as env vars dos secrets) → publica `dist/` no Pages.
- job `functions` → publica as Edge Functions. **Pulado silenciosamente** se o secret
  `SUPABASE_ACCESS_TOKEN` não existir (é o caso hoje — ver Pendências).

Deploy manual da Edge Function, quando necessário:

```bash
npx supabase functions deploy parse-obra-pdf --project-ref rlyfnlsntlasrwvmgjbo
```

Precisa de um Personal Access Token do Supabase em `SUPABASE_ACCESS_TOKEN` — o token do
`supabase login` normal **não tem permissão** e devolve 401.

## Banco (Supabase / Postgres)

As tabelas de dados seguem o mesmo padrão: **colunas soltas só para busca/ordenação, e o objeto
inteiro do app numa coluna `data jsonb`**. A fonte de verdade é o `jsonb`.

| Tabela | PK | Colunas | `data` contém |
|---|---|---|---|
| `obras` | `id` (= nº da proposta, texto) | `numero`, `cliente`, `updated_at`, `data` | a obra inteira (itens, etapas, financeiro, compras) + `grupo` (override do agrupamento por cliente) + `cadastro` (ficha do cliente), `checklist` (abertura), `capa` (`{anexoId, path}`) e `documentosLidos` (`{[anexoId]: {tipo, em}}`, anexos já aplicados pela IA) |
| `equipes` | `id` | `nome`, `integrantes` (jsonb), `cor`, `arquivada` | — (essa não usa `data`) |
| `ordens` | `id` | `numero`, `equipe_id`, `periodo_inicio`, `periodo_fim`, `data` | **histórica** — nenhum código lê ou grava (ver Decisões) |
| `agenda` | `id` | `dia`, `equipe_id`, `obra_id`, `updated_at`, `data` | o serviço do dia: obra (ou avulso) × equipe × período + endereço, referência, descrição e `itens` (ids dos itens da obra que serão montados) |
| `cronogramas` | `id` | `titulo`, `obra_id`, `updated_at`, `data` | o cronograma inteiro (tasks) + `predecessorasMacro` (ids de outros cronogramas) |
| `lembretes` | `id` | `texto`, `prazo`, `arquivado`, `ordem`, `updated_at`, `data` | o lembrete: texto, prazo, obra vinculada, concluído/em andamento/arquivado |
| `diarios` | `id` | `obra_id`, `dia`, `numero`, `updated_at`, `data` | o registro do dia: clima, equipes/presença, atividades, ocorrências, visitas, fotos, assinaturas |
| `obra_anexos` | `id` (uuid) | `obra_id`, `nome`, `path`, `mime`, `tamanho`, `categoria`, `autor`, `created_at`, `removido_em`, `removido_por` | — (**não usa `data`**: uma linha por arquivo) |
| `obra_comentarios` | `id` (uuid) | `obra_id`, `tipo` (`comentario`/`sistema`), `texto`, `autor`, `created_at`, `oculto_em` | — (**não usa `data`**: uma linha por comentário) |
| `obras_historico` | `id` (bigserial) | `obra_id`, `operacao`, `gravado_em`, `data` | a versão anterior da obra, gravada por trigger |
| `configuracoes` | `id` (só `'geral'`) | `updated_at`, `data` | as configurações do app (`normConfiguracoes`): tamanho das capas, seções abertas, ordem da lista, itens ocultos do menu, minutos para esconder os valores |
| `orcamentos` | `id` | `numero` (único), `cliente`, `status`, `obra_id`, `updated_at`, `data` | o orçamento livre: cliente, itens (com `calc` de vãos), desconto, condições (`normOrcamento`) |
| `profiles` | `id` (= auth.users) | `nome`, `papel`, `acessos text[]`, `master`, `email`, `whatsapp` | — (`nome` é o nome exibido no chat e nas menções; cada um troca o seu. `acessos`/`master`/`whatsapp` só o master muda — trigger `profiles_guarda`) |
| `notificacoes` | `id` (uuid) | `user_id` (destinatário), `tipo` (`mencao`, `compra_pedido`, `compra_aprovada`, `compra_recusada`, `comercial_liberado`, `comercial_pronto`, `comercial_revisao`, `comercial_atribuido`), `de_id`, `de_nome`, `obra_id`, `comentario_id`, `texto`, `dados` (`{itens:[{cat,itemId}]}`), `created_at`, `lida_em` | — (**não usa `data`**; só nasce pelo trigger do comentário ou pela RPC `notificar_compra`) |
| `mensagens` | `id` (uuid) | `conversa` (`geral` ou `dm:<uuid>:<uuid>`), `de_id`, `de_nome`, `para_id`, `texto`, `obra_id`, `created_at` | — (**não usa `data`**; imutável) |
| `mensagens_lidas` | (`user_id`,`conversa`) | `lida_ate` | — |
| `negociacoes` | `id` (= `numero`, `NEG-0001`) | `numero` (único), `cliente`, `etapa`, `vendedor_id`, `orcamentista_id`, `obra_id`, `updated_at`, `data` | a negociação (`normNegociacao`): cliente/obra/cidade/vendedor/`cadastro` no formato da obra, responsáveis (login), `orcamento {numeroProposta, valor, validade, pronto…}`, `revisoes`, `declinio`, `conversao`, `historico` de etapas, `capa` |
| `fin_contratos` | `obra_id` | `updated_at`, `data` | o contrato financeiro (`normContratoFin`): valor, data, forma, condição, `multaPct`, `jurosMesPct`, `parcelas [{id, descricao, vencimento, valor, forma}]`, `historico` de alterações |
| `fin_baixas` | `id` (uuid) | `obra_id`, `parcela_id` (null = sem parcela), `tipo` (`baixa`/`saldo_inicial`/`estorno`), `dia`, `principal`, `juros`, `multa`, `desconto`, `forma`, `nf_numero`, `obs`, `anexos uuid[]`, `estorno_de`, `lancado_por(_id)` | — (**não usa `data`**; imutável, só `anexos` cresce) |
| `obra_membros` | (`obra_id`,`user_id`) | `papel` | — (usada pelo **portal do cliente**: `papel = 'cliente'` liga o login à obra) |
| `portal_mensagens` | `id` (uuid) | `obra_id`, `lado` (`cliente`/`centauro`), `autor_id`, `autor_nome`, `tipo` (`comentario`/`pergunta`/`sugestao_data`), `texto`, `cronograma_id`, `task_id`, `task_nome`, `campo` (`inicio`/`termino`), `data_atual`, `data_sugerida`, `estado`, `decidido_por(_id)`, `decidido_em`, `motivo`, `created_at` | — (**não usa `data`**; imutável, só a decisão muda, por `portal_decidir`) |
| `portal_lidas` | (`user_id`,`obra_id`) | `lida_ate` | — |

- O papel `encarregado` e as policies comentadas de `schema.sql` continuam sem uso. O papel `cliente` é o do
  portal (ver Decisões) e **não tem policy em nenhuma tabela de dados**: lê tudo por RPC.
- Todo usuário novo vira `admin` (trigger `handle_new_user`), **exceto** o criado pela `portal-cliente`, que
  leva `app_metadata.papel = 'cliente'` (só a service_role grava `app_metadata`).
- Storage: buckets públicos `desenhos` (desenhos técnicos do item) e `diario` (fotos do diário).
  Leitura pública, escrita autenticada. **Leitura pública mesmo**: quem tiver a URL vê a foto.
  O bucket `obras` (anexos: contrato, comprovante, orçamento) é **privado**: só abre por URL
  assinada, que vence em 1 h (`urlsAssinadas` + cache de 50 min em `urlsComCache`). Sem policy de
  update nem de delete — arquivo enviado nunca é sobrescrito nem apagado pelo app.
- `agenda`, `cronogramas`, `lembretes` e `diarios` **não estão no `schema.sql`** — são migrations
  separadas. Se esquecer de rodar, o app não quebra: os `fetch*` correspondentes capturam o erro e
  devolvem `[]`. A exceção é o upload de foto do diário, que falha visível com "Bucket not found"
  até a `migration_diario.sql` rodar.
- `diarios` tem índice **único em (obra_id, dia)**: um registro por obra por dia, e duas abas
  abertas não conseguem criar dois.

### Estoque — a exceção ao padrão `jsonb`

| Tabela | O que é |
|---|---|
| `estoque_itens` | cadastro: `codigo` (EST-00001, único, nunca muda), `nome`, `categoria`, `unidade`, `local`, `estoque_minimo`, `arquivado`, `data jsonb` só para extras |
| `estoque_documentos` | cabeçalho de entrada/saída/ajuste/estorno: `tipo`, `numero` (único por tipo), `motivo`, `dia`, `obra_id` + `obra_rotulo`, `equipe_id`, fornecedor/NF, `responsavel`, `recebido_por`, `obs`, `estorna_id` |
| `estoque_movimentos` | uma linha por item do documento, `quantidade` com sinal (+ entra, − sai), nome e unidade fotografados |
| `estoque_contadores` | numeração dos itens e de cada tipo de documento |
| `estoque_saldos` (view) | saldo = soma dos movimentos. **Nunca gravado.** |

- Documentos e movimentos só têm policy de **SELECT**. Escrita só pelas funções `estoque_lancar`,
  `estoque_estornar` e `estoque_novo_item` (`security definer`, conferem `is_admin()`).
- Triggers dão `raise exception` em UPDATE/DELETE/TRUNCATE de documentos e movimentos — valem até
  para o `service_role` e para o SQL Editor. Item não se apaga, não troca de código e só arquiva com saldo zero.
- `obra_id` sem FK de propósito: a obra pode ser apagada, o documento não.

## Backend

Não há backend próprio. O front fala direto com o Supabase (PostgREST + Auth), protegido por RLS.
As peças server-side são duas Edge Functions:

| Função | Entrada | O que faz |
|---|---|---|
| `parse-obra-pdf` | `POST { lines: string[], filename }` + `Authorization: Bearer <jwt>` | Valida o usuário, manda o texto do PDF para a API da Anthropic (`claude-sonnet-5`, tool-use forçado) e devolve a obra estruturada. Erros → 400/401/500/502; o cliente cai no parser local. |
| `analisar-documento` | `POST { anexoId, contexto }` + `Authorization: Bearer <jwt>` | Busca o anexo **pelo id** com o login do usuário (RLS de `obra_anexos` e do bucket `obras`), manda o PDF (`document`) ou a imagem (`image`) para `claude-opus-5` com structured outputs e `fallbacks: "default"`, e devolve `{tipo, resumo, contrato, financeiro, pagamento, compra, avisos}` (`financeiro` = forma, condição, multa/juros e parcelas do contrato). **Não grava nada.** Até 20 MB. `contexto` = cliente e itens de compra da obra, sem valores. |

| `whatsapp-notificar` | gatilho: `POST { notificacaoId }` + header `x-segredo`; teste: `POST { teste: userId }` + JWT do master | Lê a notificação com a service_role, monta a mensagem (sem R$, com link para o app) e manda pela Evolution (`/message/sendText/<instância>`, `{number, text}`) para `profiles.whatsapp`. Grava cada tentativa em `whatsapp_envios`. `verify_jwt = false` (`config.toml`): quem chama é o banco. |

| `portal-cliente` | `POST { acao, ... }` + JWT | Equipe (`papel = 'admin'`): `criar {obraId, usuario, nome}` (login `<usuario>@cliente.centauroesquadrias.com.br`, senha gerada devolvida **uma vez**, `obra_membros`), `vincular`, `desvincular`, `nova_senha`, `bloquear`/`desbloquear` (`ban_duration`), `listar`. Só mexe em login de papel `cliente`. Cliente: `anexo {anexoId}` → URL assinada de 1 h se o anexo tem `portal = true` (ou é a capa). Deploy manual. |

Planejado e **ainda não implementado**: `erp-webhook`, para receber financeiro do ERP
(contrato em `docs/integracao-erp-ti.md`).

## Variáveis de ambiente (só os nomes)

| Nome | Onde vive | Para quê |
|---|---|---|
| `VITE_SUPABASE_URL` | `.env` local + secret do GitHub | URL do projeto Supabase |
| `VITE_SUPABASE_ANON_KEY` | `.env` local + secret do GitHub | chave pública do Supabase (vai para o bundle, é pública por design) |
| `ANTHROPIC_API_KEY` | secret do **Supabase** (Edge Functions → Secrets) | chave da API da Anthropic usada pela Edge Function |
| `EVOLUTION_URL`, `EVOLUTION_INSTANCE`, `EVOLUTION_APIKEY` | secret do **Supabase** (Edge Functions → Secrets) | Evolution API usada pelo `whatsapp-notificar` |
| `WHATSAPP_WEBHOOK_SECRET` | secret do **Supabase** + o mesmo valor no Vault (`whatsapp_webhook_secret`) | o gatilho do banco prova que é ele chamando a função |
| `SUPABASE_ACCESS_TOKEN` | secret do GitHub | permite o CI publicar Edge Functions |
| `SUPABASE_SERVICE_ROLE` | `seed.secrets.json` local | só para o `seed_supabase.mjs`; ignora RLS, nunca sai da máquina |

`.env` e `seed.secrets.json` estão no `.gitignore`. **Nunca commitar valores.**

## Convenções

- **Idioma**: código, comentários e commits em português. Nomes de campo em português
  (`valorRecebido`, `statusCompras`).
- **Componentes**: por padrão tudo em `App.jsx`, na ordem em que aparece na navegação. Só sai para
  arquivo próprio o que é genérico e reutilizado (`Modal.jsx`, `FotoMarkup.jsx`) ou uma tela inteira
  grande o bastante para afogar o `App.jsx` (`DiarioObra.jsx`, `PainelLembretes.jsx`, `ComprasObra.jsx`
  — ver Decisões).
- **Navegação**: sem router, mas no **histórico do navegador** (`rotas.js`). A `view = {type, ...params}`
  vai inteira no `history.state` e num hash legível (`#/obra/2729/item/5`, `#/calendario/2026-10/2026-10-05`).
  `navTo` = `pushState`, `navReplace` = `replaceState` (parâmetro da própria tela: mês, item expandido),
  `back` = `history.back()` (sem entrada anterior do app, sobe para `paiDe(view)`), `goHome` empilha o
  dashboard. O voltar do Chrome e o "← Voltar" do app são o mesmo caminho; F5 reabre a mesma tela e o
  scroll (guardado no `history.state` ao sair da tela, reaplicado por ~1,5 s depois do render).
  `guardNav` continua segurando a saída do cronograma não salvo, inclusive no `popstate`.
  Subtela que antes era estado local agora é parâmetro da view: mês/dia do calendário, obra/registro do
  diário, `tela` do estoque, `itemId` da obra, `secao` (abre a seção, vindo da Central de avisos).
  Busca/filtro de lista sobrevivem ao voltar via `useEstadoSessao` (sessionStorage).
  Tipos de view: `dashboard`, `obrasPasta` (`pasta: "andamento"|"concluidas"`), `gantt` (`obraId`),
  `print` (`obraId`), `medicaoPrint` (`obraId`, `modo`), `portalPreview` (`obraId`, a tela do cliente vista pela equipe), `avisos`, `relatorios`, `relatorio` (`tipo`, `inicio`/`fim` na agenda), `calendar` (`mes`, `dia`), `equipes`, `osPrint` (`inicio`, `fim`),
  `cronogramas` (o **macro**: todas as obras, uma por linha), `cronograma` (`id`, o micro de uma
  obra), `cronogramaPrint` (`id`), `financeiro`, `diario` (`obraId` opcional), `diarioPrint` (`obraId`, `inicio`, `fim`),
  `aprovacoes`, `estoque` (`codigo` opcional, vindo do QR), `estoqueDoc` (`docId`), `estoqueEtiquetas` (`itemIds`),
  `orcamentos` (`id` opcional = editor aberto), `orcamentoPrint` (`id`), `mensagens` (`conversa` opcional),
  `comercial` (`pasta: "andamento"|"declinadas"|"convertidas"` ou `id` = ficha da negociação; sem nada = painel),
  `financeiro` (`obraId` opcional = ficha financeira da obra; a aba do painel fica no sessionStorage).
  `relatorio` aceita `personalizar: true` (só no `history.state`), que abre o painel de filtros.
  `DiaAgenda`, as três telas do diário e as quatro do estoque continuam sendo early-returns dos
  próprios componentes, mas guiados pelos parâmetros da view (`diario` tem `obraId`/`diarioId`,
  `estoque` tem `tela`).
  O QR da etiqueta abre `/?item=EST-00012`: o `App` lê o parâmetro uma vez (sobrevive à tela de
  login), troca para `{type: "estoque", tela: {tipo: "item", codigo}}` e tira o `?item=` da URL.
- **Persistência**: o estado local muda na hora; a gravação é **debounced em 700 ms por entidade**
  (`persistObra`, `handleSaveCronograma`, `handleSaveAgendamento`, `handleSaveLembrete`,
  `handleSaveDiario`). A obra ainda passa por fila e trava de versão (ver Decisões). Agenda, lembrete e
  diário passam por `agendarGravacao`, que guarda a gravação pendente para dispará-la na hora quando a
  aba fica oculta ou fecha (`gravarPendentesAgora`); o logout dispara as pendentes e espera a fila. Equipes gravam imediatamente,
  uma por vez (`upsertEquipe`/`deleteEquipe`). O cronograma é o único com indicador de "não salvo"
  (`dirtyCronoIds`), botão Salvar e aviso ao sair. **O estoque não segue nada disso**: todo
  lançamento espera o banco responder e depois relê a lista (`recarregarEstoque`) — ver Decisões.
- **Migração de schema**: nunca migrar o banco — os campos novos entram com default em `normObra`
  / `normItem`, sempre undefined-safe. Registro antigo continua abrindo.
- **Erros**: `api.js` faz `throw` no que é essencial (obras, equipes) e `console.warn` + `[]` no
  que é opcional (agenda, cronogramas). Na UI, erro vira faixa vermelha temporária via `showError`.
- **Autenticação**: `supabase.auth.signInWithPassword`. Sem cadastro público — usuários são
  criados à mão no painel do Supabase.

## Decisões arquiteturais (e o que foi descartado)

**`jsonb` em vez de tabelas normalizadas.** A obra é um documento aninhado (itens → etapas →
datas). Normalizar exigiria migration a cada campo novo; com `jsonb` + `normObra`, campo novo é
uma linha de default. Custo aceito: não dá para fazer query SQL por campo interno.

**Importação de PDF: IA com fallback para regex.** Os orçamentos vêm todos do mesmo sistema, mas
variam muito (obra de serviço avulso sem medidas, código de tipo às vezes ausente, quebras de
linha diferentes). O regex puro exigia remendo a cada formato novo. Hoje o caminho principal é a
Edge Function com IA; se ela falhar **ou devolver zero itens**, cai automaticamente no parser
regex antigo e avisa na tela. Descartado: só regex (frágil) e chamar a Anthropic do browser
(exporia a chave).

**Leitura de anexo com IA: a IA lê, o usuário aplica.** O botão "✨ Ler com IA" (PDF e imagem) manda
o anexo para `analisar-documento`, que classifica em contrato / comprovante / nota fiscal /
orçamento de fornecedor e devolve os campos. Nada entra na obra sem passar por `LeituraIA`: valor
atual ao lado do lido, tudo editável, e só vem **marcado o que preenche campo vazio** — trocar um
valor já digitado é decisão do usuário. Quem grava é o `update` da tela da obra, então a trava de
versão vale. Descartado o "preenche direto": um R$ lido errado iria calado para o Recebido ou para
Compras. O que entra: contrato → cliente, cidade, `cadastro`, datas, valor total e observações
(acrescenta); comprovante → **soma** ao `valorRecebido`; NF e orçamento → `lancarDocumentoCompra`
(`ComprasObra.jsx`) na categoria/item escolhidos. NF de um fornecedor que já tem orçamento não
comprado no item finaliza a compra **nessa linha** (casando por `chaveCliente`), senão a cotação e
a NF da mesma compra virariam duas linhas e a cotação continuaria no A comprar.

A function recebe só o `anexoId` e baixa o arquivo ela mesma: o cliente não consegue pedir um
caminho arbitrário do Storage. Com os valores ocultos (`Sigilo`), as linhas de dinheiro ficam
travadas — não dá para conferir o que não se vê. `obra.documentosLidos` marca o anexo aplicado e
a tela avisa na segunda vez (o mesmo comprovante somaria em dobro); ele não impede, porque
reler um contrato para completar um campo é legítimo. O texto da atividade nunca leva o valor,
porque a coluna de comentários aparece com os valores ocultos. `categoria` de `obra_anexos` tem
`check` no banco: a NF de compra lida pela IA não troca a categoria do anexo. A categoria `nota_fiscal`
existe desde a `migration_financeiro.sql`, para a NF de venda anexada na baixa. O comprovante lido pela IA
**não soma mais ao `valorRecebido`**: vira uma baixa sem parcela no Financeiro (com o anexo ligado), e só
com o financeiro do contrato gerado e o acesso `financeiro`. Com o financeiro gerado, a IA também não
troca o valor total do contrato.

**Pastas por status em vez de lista única.** O "progresso médio" sobre todas as obras era falso —
metade já estava concluída. A tela inicial mostra só os KPIs gerais + duas pastas; o progresso
real aparece dentro de "Em Andamento". Pasta é só um filtro por `status`, sem campo novo: mudar o
status move a obra sozinha.

**Compras: categoria → itens → orçamentos.** Desenhado com o setor de compras. Cada categoria
(`obra.compras.perfil|pintura|acessorio|vidro`) tem `naoSeAplica` e uma lista `itens` — a mesma
obra compra vários vidros diferentes. Cada item tem `tipo` (especificação técnica), `estoque`
(`usado: ""|"sim"|"nao"` + `obs`) e uma lista `fornecedores`, que são os **orçamentos** daquele
item. Cada um tem `aprovado`, `orcamento {data, valor, obs}`, `compra {data, valor, obs}`,
`entrega {data, recebido, obs}` e `nf {numero, data}`. Status de orçamento e de item e o "valor
total gasto" são **derivados**, nunca gravados.

`normCompras` aceita três formatos: o atual (`itens`); a v1 de uma semana, com
`tipo`/`estoque`/`fornecedores` direto na categoria (vira um item `it_0`, orçamentos sem a flag
entram aprovados para manter a soma que ela fazia); e o antigo `previsto`/`realizado`/`dataCompra`/
`previsaoEntrega` (vira um item `leg` com as linhas `leg_prev` — aprovada — e `leg_real`). Ids fixos
porque `normObra` roda a cada carga; os totais antigos se mantêm e o registro só troca de formato
na primeira gravação.

**"A comprar" conta o orçamento aprovado; sem aprovação, o mais barato.** Pedir três orçamentos do
mesmo vidro é o normal, e somá-los inflaria o A Pagar e acenderia a 🚩 à toa. Por item: se alguma
linha está aprovada ou comprada, `aComprar` = soma dos orçamentos **aprovados ainda não comprados**
(dois aprovados = compra dividida); senão, o **menor** orçamento do item, como estimativa da
cotação. Uma linha conta como comprada quando a compra tem valor **ou** data, e aí entra em "gasto".
Nunca se subtrai gasto de orçado — na tela antiga (previsto × realizado) subtrair zerava o pendente
sempre que a obra já tinha gasto mais que o previsto restante. Categoria `naoSeAplica` fica fora de
tudo. A flag 🚩 acende quando `aComprar > (valorTotal − valorRecebido)`.

**Previsto por categoria.** `compras.<cat>.valorPrevisto` é o que o orçamento da obra previu gastar
naquela categoria (digitado; nome diferente do `previsto` da tela antiga, que `normCompras` converte
em orçamento). O saldo (`saldoPrevisto`) compara com **gasto + a comprar**, não só com o gasto —
senão a obra no começo "economizaria" o previsto inteiro. Positivo = economia, negativo = acima.
Sem previsto lançado, não mostra saldo.

**Status de Compras/Fabricação/Instalação são campos manuais**, não derivados das etapas dos
itens: a planilha que o escritório mantém já traz esses status prontos e é mais fiel que os
checkboxes por item.

**Gráficos em SVG puro** (`PieChart`), sem lib. Uma dependência de gráfico pesaria mais que o
donut de duas fatias que precisamos.

**Sem router.** ~12 telas num app interno não pagam a dependência; o estado `view` + pilha resolve,
inclusive o "voltar" universal.

**A O.S. sai da agenda, não das datas da obra.** Havia duas fontes de verdade para "quem faz o
quê em que dia": o `OrdemBuilder` deduzia as linhas das datas dos itens (`obraAtivaNoDia`),
enquanto o calendário é preenchido à mão arrastando obra × equipe. A O.S. imprimia a dedução, que
não era o que a equipe ia fazer. Hoje a tela de Ordem de Serviço não existe mais: o calendário
emite direto (botão no mês, com escolha de período, e no dia aberto), gerando uma folha por equipe
via `OrdemServicoPrint`. A O.S. **não é salva nem numerada** — o registro é a própria agenda, então
não há como a folha e o calendário divergirem. A tabela `ordens` continua no banco com as O.S.
antigas, mas nenhum código a lê; para consultar, é ir no Supabase.

**Dias úteis do cronograma são regra da empresa, não do cronograma.** O calendário era seg-**sáb**
e cada cronograma gravava sua cópia de `diasUteis` no `jsonb` — mas nunca houve tela para editá-la,
então era dado morto que só serviria para fazer cronograma antigo e novo discordarem. Hoje
`normConfig` (`cronograma.js`) descarta o valor persistido e impõe o `CONFIG_PADRAO` (seg-sex,
9h/dia). Consequência aceita: cronogramas criados antes esticam ao abrir. Se um dia entrar
calendário por obra ou feriado, o ponto único de mudança é `ehDiaUtil` + `normConfig`.

**O % do grupo é derivado, e defini-lo significa escrever nas folhas.** O percentual de um resumo é
a média das folhas ponderada pelas **horas de duração** (`percentPonderado`) — nunca é gravado.
Para o escritório poder dizer "Suprimentos está 50%", `distribuirPercent` consome o peso na ordem
da lista: 50% de (Metais 4d + Acessórios 2d + Vidros 3d) vira 100/25/0, e não 50/50/50. Descartado
o rateio uniforme: ele ignora que a obra anda em sequência e mostraria Vidros começando junto com
Metais. O arredondamento por folha é corrigido na folha de corte, para o grupo fechar exatamente no
valor pedido.

**Macro e micro leem a mesma verdade: as predecessoras.** A tela `cronogramas` deixou de ser uma
lista de cards e virou o Gantt macro (uma linha por cronograma, `agendarMacro` em ordem topológica).
Ligar "obra B só começa depois da obra A" grava `predecessorasMacro` na obra B; o início efetivo é
**calculado**, nunca gravado — o editor micro recebe `dataBaseEfetiva` como prop e ignora a
`dataBase` própria. Gravar a data derivada teria criado a mesma classe de bug da O.S. antiga: duas
fontes de verdade divergindo em silêncio. A coluna Pred. aceita **números de linha** (ergonomia do
MS Project) mas persiste **ids**, e a lista é ordenada por criação (não pelo `updated_at desc` do
banco), senão os números mudariam sozinhos. Ciclo não trava: as arestas que o fecham são ignoradas
e a tela avisa.

**Predecessora tem tipo, e a data manual não some ao voltar para o automático.** No micro,
`predecessoras` é `[{ id, tipo: "TI" | "II" }]`: `4` = começa quando a 4 termina, `4II` = começa junto
com a 4. Registro antigo guardava só o número e continua valendo como TI — **toda leitura passa por
`normPredecessoras`**, nunca `t.predecessoras` direto. A coluna Pred. usa o `PredInput` (rascunho +
commit no blur): um input controlado reescreveria `4I` para `4` no meio da digitação. O início
manual separou a data do modo: `inicioManual` guarda a última data digitada e `inicioFixo` diz se ela
vale (ausente = `!!inicioManual`, o comportamento antigo); o 📌 só alterna `inicioFixo`, então
desligar volta ao calculado e religar volta à data de antes. Use `inicioEstaFixo(t)`, não
`t.inicioManual`, para saber se a tarefa está presa. `config.dataBase` agora é editável na toolbar,
exceto quando o macro manda (`dataBaseEfetiva` venceria em silêncio).

**Zoom do Gantt é uma escala contínua, e o cabeçalho troca de unidade sozinho.** Macro e micro usam
`EscalaTempo.jsx`: o zoom é px por dia (`NIVEIS`, de 0,5 a 960) e Ano/Mês/Semana/Dia/Hora são só atalhos;
Ctrl + roda (ou a pinça do touchpad) aproxima mantendo a data sob o ponteiro no lugar. O cabeçalho e o fundo
desenham **só o trecho visível** (a janela vem do scroll do contêiner): em "Hora" um cronograma de seis meses
passa de 100 mil px, e uma `div` por dia/hora travava a tela. Toda posição de barra/seta continua sendo
`(data − tStart) / dia × px`, então o zoom não mexe em nada do cálculo. A escala fica lembrada por navegador
(`crono.zoom.macro`, `crono.zoom.micro`). A linha do tempo cobre pelo menos a largura da tela.

**Abaixo do micro em tela cheia, o painel da obra.** `PainelCronograma` (só na view `cronograma`; dentro da tela
da obra o resto da obra já está em volta) junta, derivado na hora: KPIs de prazo, curva planejado × realizado,
% por fase, próximas 2 semanas, atrasadas, cliente, valores (pelo Sigilo), itens por estágio, diário, equipes e
avisos, com atalhos para obra/seções, diário, financeiro, calendário, avisos e portal. O **realizado ao longo do
tempo** sai dos diários aprovados (cada atividade ligada a uma tarefa guarda o % que ela ficou no dia); o ponto de
hoje é o % atual do cronograma. % digitado direto na grade, sem diário, só aparece a partir de hoje — limite
aceito, porque o cronograma não guarda histórico do %. As contas do painel são do cronograma aberto, não da soma
dos cronogramas da obra.

**Impressão do cronograma não é o Gantt da tela.** `CronogramaPrint` é uma tabela com um `<svg>`
por linha: divs absolutas não imprimem cor sem `print-color-adjust`, e um SVG único da altura do
documento é cortado no meio da página. Linha de tabela quebra certo e o `<thead>` repete a régua.
As setas ficam de fora (atravessariam SVGs separados); coluna Pred. + legenda explicam a ligação.
O nível de detalhe é só apresentação — tarefa oculta continua nas datas e no %. A ida para a
impressão usa `navToSemGuarda`: o aviso de "não salvo" pularia a cada clique, e não há risco,
porque `cronogramas` no `App` já tem a versão em edição e o timer de gravação mora no `App`.

**Obra é um cliente com N contratos, e o agrupamento é só de apresentação.** Duas propostas do
mesmo cliente (BOL #2597 e #2695) são uma obra com dois contratos. Fundir os registros estava fora
de cogitação: o `id` da obra **é** o número da proposta, e agenda, cronograma, lembretes e diário
guardam esse `obraId` — além de os `item.id` serem sequenciais **por obra**, então concatenar itens
faria a O.S. impressa casar item errado. Então cada contrato continua sendo uma obra no banco e
quem agrupa é a tela: `agruparObras` monta o grupo, e Dashboard, as duas pastas e o Financeiro
passam a contar grupos. O **seletor de obra do Diário** também agrupa (a BOL aparecia quatro vezes
seguidas), mas só o card: o caderno continua sendo por contrato, e é uma linha por contrato dentro
do card que abre cada um — o registro do dia amarra num `obra_id` só, e `diarios` tem único em
(obra_id, dia). Calendário, Cronograma e Lembretes seguem contrato a contrato, porque lá é preciso
saber em qual proposta o serviço está sendo lançado.

A chave (`chaveCliente`/`chaveGrupo`) mora em **`src/agrupamento.js`**, não no `App.jsx`: o
`DiarioObra.jsx` precisa dela e importar do `App.jsx` faria ciclo, já que o `App` importa o diário.
Lá também está `agruparSimples`, que só agrupa; `agruparObras`, que consolida financeiro e
progresso, fica no `App.jsx` porque depende de `finObra` e `itemPercentual`.

A chave vem de `chaveCliente` (maiúscula, sem acento, sem LTDA/ME/EIRELI), então grafia diferente
ainda junta. `obra.grupo` é o override: `""` = automático, `"solo:<id>"` = separada à mão, qualquer
outra chave = juntada à mão àquele grupo. É o que resolve homônimo e o inverso, "EDGARD MAX INC."
que não bate com "EDGARD MAX INCORPORADORA LTDA".

Duas consequências deliberadas: **o grupo só vai para Concluídas quando todos os contratos
estiverem concluídos** (enquanto sobra um aberto, a obra não acabou — e o contrato já entregue
aparece dentro de Em Andamento com o selo dele); e **busca e filtro nunca partem o grupo** — se
qualquer contrato casa, o grupo inteiro aparece. Arrastar move o grupo: `handleDrop` achata os
grupos em ids antes de chamar `onReorder`, então os contratos recebem `ordem` consecutivos e não
têm como se separar depois.

Nos consolidados, o financeiro soma **contrato a contrato** via `finObra` e nunca recalcula sobre
valores já somados — o clamp `Math.max(0, total - recebido)` de `finObra` é o que impede o
adiantamento de um contrato mascarar o que o outro tem a receber. O `pct` do grupo é a média sobre
os itens de todos os contratos juntos, não a média das médias.

**A etiqueta do lembrete é derivada, o prazo é o dado.** O painel grava três fatos (`concluido`,
`emAndamento`, `prazo`) e `statusLembrete` deduz o rótulo: concluído > atrasado (prazo vencido e não
concluído) > em andamento > a fazer. Gravar "atrasado" como estado teria criado um campo que envelhece
sozinho e mente no dia seguinte — a mesma classe de problema do % do grupo no cronograma. Lembrete sem
prazo nunca atrasa, de propósito: obriga a escolher entre "tem data" e "é só uma anotação". O "hoje" do
painel vem do relógio **local**, não de `toISOString()`: às 21h no Brasil o ISO já é o dia seguinte e a
etiqueta vermelha acenderia um dia cedo.

**Diário de obra: um registro por obra por dia, nascido da agenda.** A tela não é um formulário em
branco — ao criar o registro, os serviços daquele dia daquela obra são lidos da `agenda` e viram
equipe, integrantes (todos presentes), endereço e a lista de itens. O usuário edita a diferença. É o
mesmo princípio que fez a O.S. sair da agenda: a agenda é a fonte de verdade do que a equipe faz no
dia, e o diário é o *verso* da O.S. — a O.S. é o que vai ser feito, o diário é o que foi feito.
O caderno ainda aponta os dias que têm serviço na agenda e não têm diário. Só a data é obrigatória:
formulário longo com campo obrigatório é formulário não preenchido.

**`responsavel` é campo livre, não vem do login.** Chegou a nascer com `session.user.email` e o
resultado na folha foi `salomaoengenhariapg@gmail.com` — o login é da empresa, não da pessoa que
foi à obra. Enquanto não houver cadastro de pessoas para escolher, é texto digitado. Não religar
no e-mail do login.

**Nem todo dia tem equipe: existe o grupo avulso.** Um item de `diario.equipes` com `equipeId: null`
é um grupo sem cadastro — a vistoria do escritório, você e um funcionário conferindo itens. Ele tem
`rotulo` livre (que vira o nome dele na folha) e os nomes são digitados na hora. Criar uma "equipe"
no cadastro para isso poluiria as escolhas do calendário com algo que nunca vai receber serviço.
O mesmo campo de digitar nome aparece nas equipes cadastradas, para o ajudante emprestado do dia:
`presentes` guarda os nomes, e quem não está no cadastro da equipe é exibido como chip removível.

O modelo é de **prova, não de conformidade**. Não existe obrigação legal genérica de RDO em obra
privada — a Resolução CONFEA 1.094/2017 (Livro de Ordem) foi revogada em 23/11/2023, e a Lei
14.133/2021 art. 117 §1º só obriga o fiscal de contrato público a registrar ocorrências. Por isso
ficaram de fora os campos de construtora tocando obra inteira (concretagem, índice pluviométrico,
horas ociosas de máquina, efetivo por função, cost code, resíduos) e o bloco que sobrou como mais
valioso é o de **ocorrências com responsável (Centauro/Cliente/Terceiro), horas paradas e foto** —
é o que prova que o atraso não foi nosso. Materiais recebidos/avaria estão no modelo de dados
(`materiais: []`) mas ainda sem UI.

**Foto do diário: original no Storage, traços em vetor, achatada para imprimir.** Cada foto guarda
três coisas: `urlOriginal` (a foto crua), `tracos` (o rabisco como vetor no `jsonb`) e `url` (o JPEG
achatado com os traços). O editor reabre original + traços, então dá para desfazer a seta de ontem;
a folha impressa usa a achatada, que é só um `<img>` — canvas na impressão é frágil. As duas gravam
em caminhos diferentes (`<obra>/<diario>/<foto>-orig.jpg` e `<foto>.jpg`) e a achatada leva
`?v=<timestamp>` na URL, senão o navegador continua mostrando a marcação anterior do cache.
Toda foto é reduzida a 1.600px no maior lado antes de subir: foto de celular tem 4–6 MB e o canteiro
é 4G. **Nunca base64 no `jsonb`** — foi para resolver isso que o `seed_supabase.mjs` existiu.

Cada foto tem `tamanho: "normal" | "grande"`, que **só afeta a folha impressa**: normal entra na
grade de duas colunas recortada (`cover`), grande atravessa a largura inteira e sai sem corte
(`contain`, `gridColumn: "1 / -1"`). É por foto, não por documento: numa mesma folha o detalhe do
contramarco sai grande e o resto continua miniatura. `contain` na grande é o ponto — recortar
justamente a foto que existe para ser enxergada anularia a escolha.

**Telas grandes saíram do `App.jsx`.** O diário sozinho passa de 900 linhas; empurrado para dentro,
o `App.jsx` iria a ~4.500 e a cadeia de ternários do despacho ganharia mais um nível. `DiarioObra.jsx`
e `PainelLembretes.jsx` (e depois `ComprasObra.jsx`) são telas inteiras com estado próprio e interface estreita com o `App`
(props de dados + callbacks de gravação), então o custo de separar é zero e o ganho é navegar no
arquivo. `FotoMarkup.jsx` é o caso clássico da regra antiga: genérico e reutilizado (o mesmo canvas
serve o rabisco na foto e a assinatura no dedo). Componentes pequenos continuam no `App.jsx`.

**Equipe é gravada uma por vez.** `saveEquipes` regravava a lista inteira e engolia o erro do
SELECT, então o DELETE muitas vezes nem era enviado e a função resolvia como sucesso — a equipe
sumia da tela e voltava no F5. Agora são `upsertEquipe`/`deleteEquipe`; o delete pede as linhas de
volta (`.select("id")`) e **falha se o banco não apagou nada**, porque um DELETE barrado por RLS
volta 204 sem erro. Se a gravação falhar, a equipe é restaurada na lista em vez de sumir.

**Excluir equipe virou arquivar.** Apagar a linha fazia os serviços já lançados na agenda perderem
a equipe e caírem na faixa "Sem equipe" — sumia o registro de quem fez o quê no mês passado. Hoje o
botão grava `arquivada: true`: a equipe sai das escolhas (líder da obra, "+ Adicionar" do dia) mas
continua no banco, então o dia antigo e a O.S. daquele dia seguem mostrando nome, cor e composição.
Ela reaparece na tela do dia só onde já tem serviço, com selo "arquivada" e sem receber serviço
novo. `deleteEquipe` só é chamado pelo "Excluir de vez" de equipe arquivada sem serviço e sem obra.

**Estoque é livro-razão, não documento `jsonb`.** O pedido foi "itens que jamais podem se perder", e
o padrão do resto do app é justamente o que perde dado: objeto inteiro + upsert debounced deixa uma
aba atrasada gravar um saldo velho por cima do novo, em silêncio. Então aqui: o **saldo nunca é
gravado** (é a soma dos movimentos — mesma regra do % do grupo e da etiqueta do lembrete); documento
e movimento são **imutáveis** (errou, estorna: documento novo com as quantidades invertidas,
apontando para o original, e o histórico mostra os dois); e o lançamento é **uma função no banco**
que grava cabeçalho + linhas numa transação, trava os itens com `select … for update` (em ordem de
id, para não dar deadlock) e **recusa saída maior que o saldo**. Duas pessoas tirando a última
unidade ao mesmo tempo: uma passa, a outra recebe o erro. O saldo negativo foi decisão do usuário:
bloqueia, e diferença física entra por **ajuste de inventário**, que pede justificativa. No ajuste
a tela manda a **contagem**, não a diferença — a função calcula `contagem − saldo` com o item
travado, então uma saída lançada entre abrir a tela e confirmar não estraga a contagem.

A numeração vem de `estoque_contadores`, atualizada dentro da transação. `sequence` do Postgres
pula número quando a transação falha (e saída bloqueada é falha), e buraco em ENT/SAI parece
documento sumido. A obra só fica no documento em "saída para obra" e "devolução de obra" — se uma
compra guardasse obra, o bloco "Saiu do estoque para esta obra" contaria como devolução.

A etiqueta tem QR (URL de produção com `?item=`) e Code128 (só o código). O campo de busca aceita
os dois, e `codigoDoTexto` procura só o `item=`: leitor 2D configurado como teclado americano num
Windows ABNT2 troca `/` e `?`, mas `=` e `-` ficam no lugar. Formatos de etiqueta são uma tabela
em `FORMATOS_ETIQUETA` (mm) com deslocamento X/Y salvo por navegador, porque cada impressora erra
alguns décimos. Etiqueta pequena e quase quadrada (térmica 50×30) põe o código de barras na largura
inteira embaixo do QR: espremido ao lado ele fica fino demais para 203 dpi.

`Exportar CSV` baixa itens e o livro inteiro: é a cópia que fica com a empresa, independente do
plano de backup do Supabase.

**Compras → estoque é um atalho, não uma integração.** O orçamento comprado ganha o botão
"📦 Dar entrada no estoque", que abre a entrada já com fornecedor, NF e data (esta só se estiver
marcado "Entregue" — previsão não é chegada). O item de estoque é escolhido à mão: o `tipo` de
Compras é texto livre de especificação e não casa com cadastro. Ao lançar uma **entrada**, o
orçamento grava `estoqueDoc {id, numero}` (em `normFornecedor`) e o botão vira o nº do documento,
para a mesma compra não entrar duas vezes. A obra fica só na observação do documento: compra com
`obra_id` contaria como devolução no bloco "Saiu do estoque para esta obra". A view chega em
`{type: "estoque", entradaCompra}` e o `EstoqueView` troca por `{type: "estoque"}` com `navReplace`
assim que abre o formulário — senão o "Voltar" da folha impressa reabriria a entrada.

**Excluir obra: Arquivadas → Excluídas → definitivo.** `obra.arquivo = {estado: ""|"arquivada"|"excluida",
historico: [{acao, em, por}]}`, separado do `status` (restaurar devolve a obra como estava; de Excluídas
volta para Arquivadas). O `App` guarda `obrasTodas` e passa a todas as telas só `obras` (as ativas) —
obra arquivada some do calendário, cronograma macro, financeiro, avisos e relatórios sem nenhuma tela
saber disso. Ela abre pela pasta (`obrasPasta` com `pasta: "arquivadas"|"excluidas"`), com faixa e botões.
O definitivo é a única coisa que apaga linha de `obras`: RPC `obra_excluir_definitivo` confere a senha
(SHA-256 no SQL e no cliente), exige `estado = 'excluida'`, grava a obra inteira em `obras_excluidas`
(imutável, listada na pasta Excluídas) e libera o trigger `obras_sem_delete` só para aquele id via
`set_config('app.excluir_obra', …, true)`. Agenda, diário, cronograma, anexos e comentários **ficam**.

**Obra não perde dado: trava de versão, histórico e nada de DELETE.** O `persistObra` era um upsert
cego — duas pessoas na mesma obra e a última gravação apagava a outra em silêncio. Hoje:
`fetchObras` traz o `updated_at` de cada obra (guardado em `versaoObra`, um ref, fora do `jsonb`);
`salvarObra` faz `update … where updated_at = <versão lida>` e, sem linha de volta, **não grava** —
a obra entra em `conflitos`, a faixa vermelha fica até o usuário clicar "Recarregar" e, até lá, a
obra não grava mais nada. As gravações de uma mesma obra passam por uma fila (`enfileirar`), senão
duas gravações lentas em voo dariam falso conflito; `revObra`/`revSalva` dizem se há alteração que
ainda não chegou ao banco e alimentam o aviso do `beforeunload`. Obra nova é `inserirObra` (INSERT:
proposta repetida é recusada). No banco, `obras_historico` guarda a versão anterior (no máximo uma
a cada 10 min por obra, mais toda troca de itens ou de valor total), e um trigger recusa DELETE em
`obras` — nenhuma tela apaga obra, e apagar exige desligar o trigger à mão.

**Reimportar o PDF só troca itens e valor.** O import antigo substituía a obra inteira e levava
junto compras, financeiro, bandeiras, grupo e as etapas/datas de cada item. `mesclarImportacao`
casa item por `id`, preserva o que o usuário preencheu no item, e o cabeçalho do PDF só preenche
campo vazio. Pergunta antes, e o próprio PDF entra nos anexos como orçamento.

**A ficha da obra saiu do Trello, e comentário e anexo não moram no `jsonb`.** O escritório
guardava descrição, anexos, checklist e comentários num cartão do Trello. Cadastro, checklist e
capa são poucos campos e ficam no `jsonb` (`normObra`). Comentários e anexos **não**: lá valeria
o "última gravação vence" e dois comentários ao mesmo tempo se apagariam. Viraram tabelas próprias,
uma linha por registro, com trigger que recusa DELETE e só deixa mudar `oculto_em` (comentário) ou
`categoria`/`removido_em` (anexo) — mesmo padrão do estoque. Remover anexo é lixeira; o arquivo fica
no Storage. O autor é digitado e lembrado no navegador (`lerAutor`), nunca o e-mail do login — a
mesma decisão do `responsavel` do diário. A atividade automática (`registrarAtividade`: status,
anexos, checklist, obra cadastrada, import do PDF) é um comentário `tipo: 'sistema'`, fire-and-forget.

**Capa automática.** Sem capa escolhida à mão (★ nos anexos, `obra.capa`), a capa é a primeira
foto da obra — anexo da categoria `foto`, imagem, fora da lixeira (`fetchFotosCapa`). É derivada,
nada é gravado. Só a categoria foto: comprovante ou projeto em imagem não vira capa.

**Configurações valem para todos, e o padrão entra na chave da preferência.** `ConfigProvider`
(main.jsx, por fora do Sigilo, que lê `sigiloMinutos`) carrega a linha `'geral'` depois do login;
sem a tabela, valem os padrões de `normConfiguracoes` e a tela não salva. Seções da obra e ordem da
lista continuam lembradas por navegador, mas a chave leva o padrão configurado
(`obra.secao.<id>.a|f`, `dash.sortBy.<ordem>`): mudar a configuração recomeça todos do novo padrão,
em vez de a escolha antiga de cada navegador vencer calada. A senha da tela é só um SHA-256 em
`Configuracoes.jsx` (repositório público) — tranca visual como a do Sigilo, não segurança.

**Tela da obra em seções recolhíveis.** Cabeçalho fixo (capa, proposta, status, datas) e, abaixo,
`Secao` recolhíveis — Cadastro e Anexos abertas, Checklist, Itens, Compras, Financeiro e Equipe
fechadas — com a coluna de comentários à direita. Fechada, a seção **não monta** (Compras fechada
nem busca o estoque). Aberta/fechada é preferência por navegador (`obra.secao.<id>`).

**Exportar dados.** O menu baixa um JSON com todas as tabelas (`fetchBackupCompleto`), independente
do plano do Supabase. Pede os valores liberados, porque leva o financeiro. Os arquivos em si
(anexos, fotos, desenhos) ficam só no Storage — o backup do banco do Supabase também não os inclui.

**Troca de aba não recarrega mais.** Ao voltar para a aba o supabase-js reemite `SIGNED_IN`/
`TOKEN_REFRESHED` com um objeto de sessão novo; o efeito de carga dependia de `[session]`, ligava
`loading` e desmontava a tela aberta. Hoje `onAuthStateChange` mantém o objeto quando o usuário é o
mesmo e a carga depende de `userId`. Não voltar a depender do objeto `session` em efeito de carga.

**Medição (plano de corte) é do item e separada do orçamento.** `item.medicao = {unidades: [{L, H,
contramarco: "sim"|"nao"|"", ambiente, obs}], medidoPor, medidoEm}` — uma linha por unidade
(`normMedicao` completa até a `qtd`, nunca corta linha preenchida). O L×H do PDF continua sendo o
vendido; diferença acima de 10 mm aparece destacada. `mesclarImportacao` preserva `medicao`.
A folha `MedicaoPrint` sai em branco (para anotar na obra) ou preenchida. Pedido de compra a partir
das medidas ainda **não existe**.

**Trava de etapas só em obra nova.** `obra.regrasEtapas = 2` (e `criadaEm`) é gravado no cadastro
manual e no import de PDF de proposta nova; obra sem o campo segue livre como antes. Com a trava:
Conf. Medidas só marca com o item medido; Produção, com Conf. Medidas feita **e**
`comprasLiberamProducao` (toda categoria aplicável com o item do estoque ou comprado com previsão de
entrega); Instalação depois da Produção; Acabamentos depois da Instalação; não desmarca etapa com a
seguinte marcada; `statusFabricacao` não vai para "Em andamento"/"Concluído" sem Compras liberadas.
Medir **não** é pré-requisito para comprar: o que existe é o registro `compras.conferido {por, em}`
("itens conferidos para compra"), que não trava nada e vira aviso na Central quando falta.

**Relatórios: folha A4 + "Salvar como PDF", gráficos em SVG próprio.** Formato escolhido por ser o
mesmo das outras folhas (O.S., diário, cronograma): sai em papel, vira PDF para WhatsApp/e-mail e não
pede dependência. Cada relatório (`Relatorios.jsx`) é calculado na hora — nada gravado, nada de
histórico — e todo gráfico vem com a tabela na mesma folha, porque papel não tem "passar o mouse".
Paleta em `graficos.jsx`: categórica em **ordem fixa** validada para daltonismo (a ordem é a garantia),
rampa azul para escala ordenada (etapas) e nunca as cores de status empilhadas (falham no teste).
O financeiro só monta com os valores liberados (`useSigilo`). Os cálculos que o App e os relatórios
dividem saíram para `calculos.js`, senão `Relatorios.jsx` teria que importar o `App.jsx` (ciclo).
Atalhos: botão "🖨 Relatório" na Central de avisos e no Financeiro, "📈 Relatório do mês" no calendário.

**Orçamento livre é separado da obra, e a quantidade por vão é derivada.** O orçamento oficial
continua saindo do Wvetro (é ele que vira obra, com `id` = nº da proposta). O livre é para o que o
Wvetro não faz bem — serviço, acabamento, manutenção — e mora na própria tabela, numerado `OL-0001`
(o próximo depois do maior; único no banco). `obraId` é só um vínculo opcional que preenche o
cliente vazio: aprovar **não** cria obra. Item pode ter `calc {modo, perda, vaos[]}` (L × H × qtd em
mm): a quantidade sai de `qtdItem` (perímetro, 3 lados, 2 alturas, largura, altura, área, por vão
+ % de perda) e nunca é gravada — editar um vão não deixa total velho. "Importar vãos de uma obra"
(`vaosDaObra`) usa a medida da Medição quando a unidade foi medida e o L × H do orçamento no resto;
item sem medida (serviço) fica de fora. Cores e dados da folha seguem a identidade visual
(`#ED5454`/`#34353A`, `assets/logo-cor.svg`, ícone como marca d'água) e o rodapé do Wvetro
(`EMPRESA`). Gravação igual ao diário (debounced, última gravação vence); valores passam pelo
Sigilo e a folha sai sem preços com os valores ocultos.

**Relatório personalizável: o filtro é recorte, não outro relatório.** Cada relatório continua
abrindo completo ("Gerar completo" no hub zera o filtro); "⚙ Personalizar" recorta por obra (o
cliente marca todos os contratos), item (só com obra escolhida — item do orçamento na carteira, item
de compra em Compras), categoria, situação, status, área, equipe, e escolhe as partes da folha.
O filtro mora no `sessionStorage` por tipo (`rel.filtro.<tipo>`), sobrevive ao voltar e ao F5, e
**sai impresso no cabeçalho** ("Recorte: …") — folha recortada sem dizer o recorte passaria pela
inteira. Obra escolhida à mão entra mesmo concluída. Partes novas e longas (itens da obra, detalhe
das compras, lista dia a dia, compras por categoria) começam desligadas, para o completo não mudar.

**Menção e chat: a pessoa é o login, não o nome digitado.** O comentário continua com o `autor`
digitado, mas a menção precisa de destinatário — então "@Nome" marca um `profiles.id` e quem
recebe é quem entra com aquele e-mail. **Exige um login por pessoa** (Authentication → Users); com
o login único da empresa não há a quem notificar. O comentário grava `mencoes uuid[]` e um trigger
`security definer` cria as `notificacoes` (o cliente não tem INSERT nelas: ninguém fabrica
notificação para outro). Mensagem e notificação são imutáveis como o comentário; a única escrita
do dono é `lida_em` / `mensagens_lidas`. A conversa direta tem chave `dm:<menor>:<maior>` conferida
por `check` no banco. Sino e cartinha acendem pelo Realtime (respeita RLS) e, sem ele, a cada
minuto e ao voltar para a aba. Sem a migration, os dois ícones e o item do menu somem e o
comentário comum grava como antes (`mencoes` só vai no INSERT quando há alguém marcado).

**Aprovação de compra: por login, com acesso dado pelo master.** Antes qualquer um clicava "Aprovar"
no orçamento e o sócio aprovava no papel. Hoje o item de compra tem `aprovacao {estado: ""|pendente|
aprovada|recusada, pedidoPorId/Por/Em, obs, decididoPorId/Por/Em, motivo}` (`normAprovacao`) e o
orçamento aprovado leva `aprovadoPor/Em`. Compras pede (um item ou o lote dos orçados, **uma**
notificação por pedido), o aprovador decide em ✅ Aprovações (`AprovacoesCompra.jsx`) ou dentro da obra,
e Compras recebe o retorno. Quem pede e quem aprova é o **login** (`profiles`), não o nome digitado: aqui
a identidade é o controle — exceção deliberada à regra do `autor`/`responsavel` digitado.
Acessos (`ACESSOS` em `Comunicacao.jsx`: `aprova_compras`, `compras`, `financeiro`, `ver_valores`, `comercial`, `orcamentista`) moram em `profiles.acessos`;
só o master (`profiles.master`, marcado à mão no SQL — o e-mail não vai para o repositório) muda, na
seção "Pessoas e acessos" de Configurações, que para ele abre sem a senha. Os destinatários quem
escolhe é o banco (`notificar_compra`, pelo acesso), e "aprovada/recusada" só sai de quem tem
`aprova_compras`. O texto do aviso nunca leva R$. Sem a migration, `acessos` vem `null`: todo mundo
aprova como antes e não há pedido. Limite aceito: a flag `aprovado` continua no `jsonb` da obra, então
o banco não impede alguém de marcá-la por fora — fica o rastro em `aprovadoPor` e `obras_historico`.
**WhatsApp é um espelho do 🔔, não um canal à parte.** Todo INSERT em `notificacoes` de quem tem
`profiles.whatsapp` dispara, por `pg_net` (assíncrono), a `whatsapp-notificar`, que manda pela Evolution.
Um ponto só: tipo novo de notificação já sai no WhatsApp sem mexer em nada. Falha do WhatsApp nunca
impede a notificação (o gatilho engole o erro) e fica em `whatsapp_envios`. O segredo do gatilho mora no
Vault, não no repositório; sem ele no Vault o gatilho não chama nada. O número é editado e testado pelo
master em Pessoas e acessos.

**O cronograma é a fonte única do planejamento.** Havia três agendas que não se falavam: datas por
item na tela da obra (`item.inicio`/`diasExec`, cada item isolado), o Cronograma Comercial (ligado à
obra só pelo `obraId`) e o Calendário montado à mão. Hoje o cronograma da obra (o mais antigo com
aquele `obraId`, `cronogramaDaObra`) mora embutido na seção 📅 da tela da obra (`CronogramaEditor
embutido`) e é o mesmo do macro (menu "Cronograma"). A tarefa ganhou `itemId`, `etapa` e `equipeId`;
o modelo gerado dos itens já os grava e encadeia cada item Corte → … → Acabamento (Corte espera os
Metais). Ao criar o cronograma de obra antiga, a data que estava no item vira a tarefa de Instalação
fixada. Tudo o mais é **derivado** em `planejamento.js`, nunca gravado:
- **Itens**: o período de cada item (e por etapa) vem de `datasDosItens`; a tela não edita mais data.
- **Calendário**: cada dia útil de tarefa com equipe vira um serviço `planejado: true` com `origem
  {cronoId, taskId, dia}` (`servicosPlanejados`). As telas recebem `agendaEf` = manual + planejado.
  Mexer num planejado no calendário grava uma linha **real** com a mesma `origem` e id fixo
  (`idAjuste`), que substitui só aquele dia; remover grava `cancelado: true`. É uma direção só:
  calendário nunca reescreve o cronograma. Copiar/repetir dia tira a `origem` (vira manual).
- **Choques** (`conflitosAgenda`): mesma equipe em obras diferentes no mesmo dia, com "Dia todo",
  o mesmo turno duas vezes ou mais de 9 h. Manhã numa e tarde na outra não é choque. Aparece no
  mês (⚠), no dia (selo na equipe), no cronograma (⚠ na coluna Equipe) e na Central (nas duas obras).
- **Diário**: dia com serviço até hoje e sem registro, ou registro em `rascunho`, é pendente
  (`diariosPendentes`) — nada é gravado até alguém abrir. O registro nasce `rascunho` com uma
  atividade por tarefa prevista no dia (`tarefasDoDia`, com `percentPlanejado` no fim do dia e
  `percentAntes`). Cada uma recebe ✔/◐/✖; **Aprovar** grava o `percent` da tarefa no cronograma e,
  quando todas as tarefas do item naquela etapa chegam a 100%, marca a etapa do item — respeitando
  `regrasEtapas.js` (travou, só avisa). Diário antigo sem `status` conta como aprovado.
- **Prazo** (`situacaoTarefa`, `terminoProjetado`, `andamentoObra`): o % é comparado com o que
  deveria estar pronto agora (horas úteis decorridas), com 5 pontos de folga. Tarefa atrasada empurra
  o término pelo que falta no ritmo planejado → "~N dias de atraso" no cabeçalho da obra, no macro e
  aviso quando passa da `dataLimiteEntrega`.
Limite aceito: tarefa **sem equipe** não vai ao calendário e por isso não gera diário pendente.
- **Não se aplica** (`task.naoSeAplica`, botão "⊘ Não se aplica" na barra, vale para a linha e tudo dentro
  dela): a linha fica riscada na grade e na folha, mas `duracaoParaHoras` devolve 0, o 📌 dela é ignorado,
  não estica o grupo, não pesa no % e `tarefasAgendadas` a pula (sem calendário, diário nem atraso). Quem
  dependia dela começa onde ela começaria. Ex.: os metais já estão na obra. Preferido a excluir porque
  reativar devolve a linha como estava.
- **Duplicar** ("⧉ Duplicar" na barra): copia a linha selecionada e tudo dentro dela logo abaixo do bloco — o caso é
  montar Produção à mão e repetir em Instalação. A cópia começa quando a original termina (TI na original), as
  ligações internas apontam para as cópias, e nasce sem %, sem 📌 e **sem `etapa`** (mantém `itemId`): com a etapa
  copiada, aprovar o diário da Instalação marcaria a Produção no item.
- **Excluir cronograma pede senha** (`ExcluirCronograma`, `HASH_SENHA_CRONOGRAMA` no App.jsx — só o
  SHA-256, tranca visual): 🗑 na linha do macro e "🗑 Excluir cronograma" na barra do editor (dentro da obra e
  em tela cheia). Espera o banco antes de tirar da tela (`deleteCronograma` falha se a RLS não apagar nada) e
  registra a atividade na obra. Diários e serviços manuais do Calendário ficam; os dias planejados somem.

**Comercial: a negociação é registro próprio, e vira obra copiando os anexos.** Antes da obra existe o
funil: prospecção → aguardando orçamento → em orçamento → orçamento pronto → negociação → convertida |
declinada (com motivo; reabre). Não é uma obra com status "prospecção" porque o id da obra é o nº da
proposta do Wvetro, que só nasce no orçamento, e porque a obra entraria em todas as contas do app. Então
`negociacoes` tem id próprio (`NEG-0001`, o próximo depois do maior, único no banco) e a mesma trava de
versão da obra (`useNegociacoes`): comercial e orçamentista mexem no mesmo registro. Cliente, endereço e
`cadastro` ficam no formato da obra, para `CadastroObra` servir e a conversão só copiar. Fotos, anexos e
comentários usam `obra_anexos`/`obra_comentarios` com o id `NEG-…` (sem FK com obras, de propósito) — a
coluna de atividade é o histórico ativo, e `historico` no `jsonb` guarda cada troca de etapa com o login.
Quem faz cada passo é o **login** (como nas aprovações): acessos `comercial` (cria, libera, negocia,
converte, declina) e `orcamentista` (pega e devolve pronto); sem a migration de acessos todos podem tudo.
Cada passo avisa pelo 🔔 (`notificar_comercial`: a pessoa escolhida, ou todos com o acesso) e, pelo gatilho,
no WhatsApp. "Converter em obra" abre o `NovoContrato` com `inicial`; depois do INSERT, `copiarAnexos`
copia cada arquivo **dentro do Storage** (`path` é único em `obra_anexos`, não dá para reaproveitar a linha),
a capa vai junto, o checklist marca pelas categorias, a obra grava `origemComercial` (selo "↩ veio de NEG-…")
e a negociação vai para `convertida` com `conversao.obraId`. "Parada há N dias" sai de `etapaEm`; nada grava
atraso. O valor exibido é o orçado, ou o estimado enquanto não há orçamento.
Declinada pode ser **excluída de vez só pelo master** (🗑 na pasta Declinadas e na ficha): a RPC
`negociacao_excluir` confere `is_master()` e a etapa, guarda a cópia em `negociacoes_excluidas` e libera o
trigger anti-DELETE só para aquele id (mesmo desenho da exclusão de obra). Anexos e comentários ficam com o
id antigo, por isso o número **nunca volta**: `proximoNumeroNeg` conta os excluídos e um trigger recusa INSERT
de id já excluído.

**Financeiro por contrato: plano de parcelas + baixas imutáveis, e a obra só espelha.** Antes a obra
tinha `valorTotal` e `valorRecebido` digitados por qualquer um, sem data nem parcela. Hoje o financeiro de
cada obra nasce do contrato (`fin_contratos`, popup "Gerar financeiro": valor, forma, condição, multa/juros
e as parcelas, geradas por "entrada + N vezes" ou à mão — a soma tem que fechar com o valor) e cada
recebimento é uma linha de `fin_baixas`. Baixa tem `principal` (abate da parcela), `juros`, `multa` e
`desconto`; o caixa é principal + juros + multa − desconto (pagou 950 numa parcela de 1.000 com 50 de
desconto: principal 1.000, a parcela quita). Baixa ligada a uma parcela abate nela; sem parcela (e o
excedente) abate na ordem de vencimento. Saldo e situação da parcela (a vencer / vence hoje / vencida /
parcial / paga) são **derivados** em `situacaoContrato`, nunca gravados. Multa e juros vêm **sugeridos**
(multa % única + juros simples ao dia) e são editáveis. Baixa é imutável como o estoque: errou, estorna
(linha `estorno` apontando para a original, os dois aparecem riscados); só `anexos` cresce (comprovante/NF
que chega depois). Renegociar (mudar parcela) é permitido e fica em `historico`; com recebimento lançado
pede motivo, e parcela com baixa ligada não sai da lista. Ao gerar, o `valorRecebido` antigo da obra pode
entrar como baixa `saldo_inicial`.
Quem grava é o **acesso `financeiro`** (ou o master) — conferido no banco (RLS), separado do `ver_valores`
(que só abre a visão). Os outros veem a tela em leitura.
A obra guarda o **espelho**: `valorTotal` = contrato, `valorRecebido` = principal recebido e
`financeiroResumo` (`resumoParaObra`: forma, condição e as parcelas com saldo). Quem escreve é a tela
Financeiro (efeito que compara com `espelhoDiferente` — sem depender da ordem das chaves do jsonb — e grava
pelo `updateObra`, com trava de versão), depois de cada lançamento e ao abrir, se alguém lançou e não
espelhou. Por isso Dashboard, `finObra`, a 🚩 de compras e os relatórios seguem funcionando sem saber das
tabelas. A seção Financeiro da obra só lê (o campo "Valor Recebido" saiu) e tem o botão para a ficha. O
"vencido" do espelho é calculado na leitura (`vencidoDoResumo`), e a Central de avisos ganhou a área
Financeiro (sem financeiro gerado; parcela vencida). Reimportar o PDF não troca o valor com financeiro gerado.
**Rascunho da IA em lote.** Na aba "Sem financeiro", "✨ Gerar rascunhos com IA" lê o contrato anexado mais
recente de cada obra (`fetchContratosAnexados`; só PDF/imagem até 20 MB, duas leituras por vez) com a
`analisar-documento`, que devolve também o bloco `financeiro {forma, condicao, multaPct, jurosMesPct,
parcelas[]}`, e grava em `fin_contratos` com `conferido: false` + `rascunho {anexoId, anexoNome, resumo,
avisos}` (`contratoDoRascunhoIA`: o que a IA não trouxe cai no que a obra tem, e o que não fecha vira aviso —
valor diferente da obra, soma das parcelas, parcela sem vencimento). Rascunho **não vale**: fica fora dos
indicadores e do a receber, não espelha na obra e não recebe baixa. Aparece na aba "A conferir"; na ficha,
"Conferir e ativar" abre o popup com os avisos e o link do contrato, "Salvar rascunho" guarda sem as travas
e "Confirmar e ativar" exige soma fechando e todo vencimento preenchido — é aí que entra o saldo inicial.
Contrato gravado antes do campo existir conta como conferido (`conferido !== false`). A mesma tela lista as
obras sem contrato anexado e as com contrato que a IA não lê. Roda no navegador, com o login de quem clica
(RLS e acesso `financeiro` valem) — a IA demora ~20 s por contrato, então a aba precisa ficar aberta.

**Portal do cliente: o cliente lê por RPC, nunca a tabela.** O cliente entra com login próprio (usuário +
senha gerada pela `portal-cliente`; o usuário vira e-mail interno, e as duas telas de login completam o domínio
quando não há `@`) e a `Portaria` (main.jsx) troca o app inteiro pelo `PortalCliente` — sem Sigilo, Config ou as
cargas da equipe. O `jsonb` da obra traz compras, valores e financeiro, então dar SELECT em `obras`/`cronogramas`
ao cliente exporia tudo pelo devtools: ele não tem policy em nenhuma tabela de dados, e o que o portal mostra
sai de `portal_obra()` (security definer, confere `is_cliente_da`): itens sem R$, cronogramas sem equipe/comentário,
diários **aprovados** só com clima, atividades e fotos achatadas (sem ocorrências nem assinaturas) e anexos com
`portal = true` (o 👁 de cada anexo). As datas o portal calcula com `agendarMacro`/`andamentoObra`, iguais às da
equipe: a RPC devolve também a `cadeia` de cronogramas de que o da obra depende (`predecessorasMacro`), sem nome
— sem ela o início herdado sairia diferente. Nada é gravado além das mensagens.
A conversa (`portal_mensagens`) é imutável e o nome do autor sai do perfil. A **sugestão de data** só vale depois
de aprovada: "Aprovar" em `PortalObra` aplica na tarefa pelo `handleSaveCronograma` (início → 📌 na data;
término → `durValor` = dias úteis do início atual até o fim do expediente do dia) e só então `portal_decidir`
grava quem aprovou — a conversa é o registro. Mensagem de cliente avisa no 🔔 (e no WhatsApp) quem tem o acesso
`portal`; sem ninguém marcado, toda a equipe. A Central de avisos ganhou a área Portal (pendente, sem resposta).
`profiles` de cliente ficam fora do chat, das menções e de "Pessoas e acessos" (`fetchPessoas`). Os buckets
públicos (`desenhos`, `diario`) passaram a aceitar escrita só de admin. A equipe vê a tela do cliente em
"👁 Ver como o cliente" (`portalPreview`, conversa só leitura).

**Caixa alta nos cadastros é um ouvinte, não um onChange por campo.** `caixaAlta.js` (ligado no `main.jsx`)
escuta `input` na captura, antes do React, e converte o campo para maiúscula quando ele está dentro de um
`data-caixa-alta`; `data-livre` mais próximo desliga (observações, e-mail do orçamento, unidade do estoque).
E-mail, senha, número e data ficam de fora pelo tipo. O valor é escrito pelo **setter do protótipo**: com
`el.value = …` o React acha que nada mudou e engole o onChange. Marcados hoje: `CadastroObra` (obra, novo
contrato, comercial), equipes, item do estoque, cliente do orçamento livre, fornecedor de Compras e os popups
do Financeiro. Grava em maiúscula, então o que já estava gravado em minúscula continua assim até ser editado.
Formulário novo de cadastro: ponha `data-caixa-alta` no contêiner.

**Central de avisos é derivada.** `avisosDaObra` (avisos.js) deduz tudo dos dados — nada é gravado.
Documentos vêm de `fetchResumoAnexos` (categoria dos anexos fora da lixeira) ou do checklist marcado.
O contador do menu e o chip "⚠ N pendências" do cabeçalho da obra usam a mesma função sem os anexos
(por isso o chip ignora a área Documentos).

## Armadilhas conhecidas

- **Item com `id` repetido na mesma obra quebra a edição.** `updateItem`/`toggleEtapa` acham o item
  pelo `id`; em 01/10/2026 as obras #1142 (item 18) e #1487 (item 2) tinham dois itens com o mesmo id,
  então mexer em um altera os dois (etapas, medição). Corrigir o dado à mão ou reimportar o PDF.
- **`ordem` é `Date.now()`, então a coluna precisa ser `bigint`.** `lembretes` é a única tabela que
  copia o `ordem` do app para uma coluna solta; ela nasceu `int` e recusava todo lembrete novo com
  `value "1788184147925" is out of range for type integer`. A agenda escapou porque lá o `ordem`
  mora só dentro do `jsonb`. Se um dia outra tabela ganhar coluna `ordem`, ela nasce `bigint`.
- **`<input type="number">` controlado mostra zero à esquerda.** Com o campo em `0`, digitar 35
  exibia `035`: o React não reescreve o DOM quando `Number("035") === 35`. Campo de % usa
  `InputPercent` (`type="text"` + `inputMode="numeric"`, limpa e seleciona no foco).
- **Obra sem `itens` é normal agora** (cadastro manual antes do PDF): `normObra` usa
  `(o.itens || [])`. Código novo que lê itens deve contar com lista vazia.
- **Gravar obra fora do `persistObra`/`criarObra` fura a trava de versão.** Não existe mais
  `upsertObra`; qualquer escrita em `obras` precisa passar pela fila e atualizar `versaoObra`,
  senão a próxima gravação da própria aba vai dar falso conflito.
- **`obras_historico` cresce para sempre** (triggers recusam DELETE). Para podar, desligar o trigger
  `obras_historico_imutavel` à mão no SQL Editor.
- **A senha dos valores (`SENHA_FINANCEIRO`, em `Sigilo.jsx`) é uma constante no código do cliente.**
  Está no bundle publicado; qualquer um lê no devtools. É uma tranca visual, não segurança: os
  valores chegam ao navegador do mesmo jeito. Todo R$ nasce oculto; a mesma senha libera o app
  inteiro (olho da barra do topo, olho do bloco, clique no valor ou a tela Financeiro) até
  recarregar, sair ou clicar no olho de novo. Exceção: quem tem o acesso `ver_valores` ("Vê valores",
  marcado pelo master em Pessoas e acessos) entra com tudo aberto — `LiberaValores` (App.jsx, dentro do
  `ComunicacaoProvider`) chama `liberarSempre` do Sigilo; o olho oculta e reabre sem senha e não há
  ocultação por inatividade para essa pessoa. Valor novo na tela passa por `<Dinheiro v={...} />`,
  campo de valor por `<Oculto>`; folha impressa **omite** o valor quando oculto, em vez de imprimir
  a máscara. O CSV de movimentos do estoque sai sem a coluna "Valor unit." quando oculto.
- **`pdf.js` vem de CDN em runtime**, injetado por `useEffect` no `App`. Sem internet (ou com o
  CDN fora), a importação de PDF falha com "pdf.js não carregado". Não usar `<script>` no JSX
  para carregá-lo: o React não executa esse script — foi exatamente esse o bug que quebrou o
  import por semanas.
- **`extractPdfLines` começa na página 2** — a página 1 do orçamento é capa e é ignorada de
  propósito. PDF com layout diferente perde a primeira página de itens.
- **Arrastar para reordenar é sensível a duas coisas**: o card precisa nascer `draggable`
  (a trava de "só arrasta pela alça" vive num `useRef`, não em estado, porque o navegador decide
  no `mousedown`, antes de qualquer re-render); e o cálculo do destino usa a lista **já ordenada**
  (`displayed`), não o array cru — usar o cru dessincroniza depois do primeiro arrasto.
- **`item.inicio`, `item.diasExec` e `item.etapas[*].inicio/entrega` são vestigiais.** As datas
  saem do cronograma; os campos continuam em `normItem` (registro antigo abre) e só são lidos uma
  vez, para semear a Instalação ao criar o cronograma da obra. Não voltar a editar data no item.
- **`obra.material`** (dataLimite/dataCompra/previsaoEntrega) ainda é criado em três lugares mas
  **não tem mais UI** — as datas viraram por categoria em `obra.compras`. Campo vestigial.
- **`parsePDFFile` está morto**: ninguém chama. O fallback usa `parseObraLines` direto.
- **No editor do diário, mutação lê `ref.current`, render lê a prop `diario`.** O `useEffect` que
  sincroniza o ref só roda depois da pintura, então dois cliques no mesmo ciclo (clicar rápido em
  tempo e praticabilidade) liam a mesma versão antiga e o segundo apagava o primeiro. O `salvar()`
  atualiza o ref **antes** de avisar o pai. Se for adicionar campo novo, siga a regra: `ref.current.x`
  para montar o próximo estado, `diario.x` para exibir.
- **O canvas do rabisco precisa de CORS na foto.** O `<img>` do editor usa `crossOrigin="anonymous"`
  porque sem isso o canvas fica "tainted" e o `toBlob()` do achatamento estoura `SecurityError`.
  O Storage público do Supabase manda `Access-Control-Allow-Origin: *`; se um dia as fotos migrarem
  para bucket privado com URL assinada, esse é o ponto que quebra.
- **TypeScript é decorativo**: `tsconfig.json` existe e `typescript` está nas devDependencies,
  mas o app é todo `.jsx` e não há `tsc` em nenhum script. Idem `vite-plugin-singlefile`, que
  está nas deps mas não é usado no `vite.config.js`.
- **Deploy do Pages às vezes trava na fila** do GitHub (job `deploy` fica em `queued`
  indefinidamente com build já verde). Cancelar o run e disparar de novo resolve.
- **O PostgREST devolve no máximo 1000 linhas e corta calado.** Toda leitura de lista passa por
  `todasAsLinhas` (`api.js`), que pagina com `.range()` — sempre com uma ordem única (`.order("id")`
  de desempate), senão páginas pulam/duplicam linha. As tabelas de migration separada usam
  `lerOpcional`: só "tabela não existe" vira `[]`; erro de rede sobe e aparece na faixa vermelha.
- **Etiqueta impressa do localhost aponta para produção** de propósito (`URL_ITEM` em
  `Estoque.jsx`). Para testar o QR no dev, abra `http://localhost:<porta>/?item=EST-00001` à mão.
- **`npm run dev` sobe na 5174 quando a 5173 está ocupada** — o `vite.config.js` não lê `PORT`,
  então a porta que o preview anuncia pode não ser a real. Conferir no log do Vite.

import { Fragment, useState, useEffect, useRef, useCallback, useMemo, useDeferredValue } from "react";
import logoWhite from "./assets/logo-white.png";
import logoDark from "./assets/logo-dark.png";
import { supabase } from "./supabase";
import { fetchObras, fetchObra, salvarObra, inserirObra, inserirComentario, fetchBackupCompleto, fetchEquipes, upsertEquipe as dbUpsertEquipe, deleteEquipe as dbDeleteEquipe, fetchCronogramas, upsertCronograma, deleteCronograma as dbDeleteCronograma, fetchAgenda, upsertAgendamento, deleteAgendamento as dbDeleteAgendamento, fetchLembretes, upsertLembrete, deleteLembrete as dbDeleteLembrete, fetchDiarios, upsertDiario, deleteDiario as dbDeleteDiario, fetchEstoqueItens, fetchFotosCapa, fetchOrcamentos, upsertOrcamento, deleteOrcamento as dbDeleteOrcamento, excluirObraDefinitivo, notificarCompra, copiarAnexos, emailDoLogin } from "./api";
import ComercialView, { useNegociacoes, contarPendentesComercial } from "./Comercial";
import AprovacoesCompra, { contarAguardando } from "./AprovacoesCompra";
import { normArquivo, obraAtiva, comPasso, AcoesArquivo, PastaArquivo, ACAO_ROTULO } from "./ArquivoObras";
import OrcamentosView, { OrcamentoPrint, normOrcamento } from "./OrcamentoLivre";
import { cronogramaDaObra, cronogramasDaObra, datasDosItens, servicosPlanejados, agendaEfetiva, conflitosAgenda, andamentoObra, idAjuste } from "./planejamento";
import { agendar, agendarMacro, situacaoTarefa, percentEsperadoEm, SITUACAO_ROTULO, CONFIG_PADRAO, normConfig, fmtDataHora, textoDuracao, textoDias, MESES_ABBR, DOW1, ehDiaUtil, renumerarIds, descendentesDe, indicesVisiveis, distribuirPercent, normPredecessoras, parsePredecessoras, textoPredecessoras, inicioEstaFixo, naoSeAplica, toLocalISO } from "./cronograma";
import CronogramaPrint from "./CronogramaPrint";
import { useEscalaTempo, ControleZoom, CabecalhoTempo, FundoTempo } from "./EscalaTempo";
import PainelCronograma from "./PainelCronograma";
import Modal from "./Modal";
import PainelLembretes, { normLembrete } from "./PainelLembretes";
import DiarioView, { DiarioPrint, normDiario } from "./DiarioObra";
import ComprasObra, { comprasTotais, normCompras, fornecedoresConhecidos } from "./ComprasObra";
import EstoqueView, { EstoqueDocumentoPrint, EtiquetasPrint, SaidasEstoqueObra, numeroDoc } from "./Estoque";
import { SigiloProvider, Dinheiro, Oculto, OlhoFinanceiro, useSigilo, MASCARA } from "./Sigilo";
import CadastroObra, { normCadastro } from "./CadastroObra";
import AnexosObra, { enviarArquivos, urlsComCache } from "./AnexosObra";
import LeituraIA, { normDocumentosLidos } from "./LeituraIA";
import ComentariosObra, { lerAutor } from "./ComentariosObra";
import { ComunicacaoProvider, SinoNotificacoes, BotaoMensagens, ChatView, MeuPerfil, useComunicacao } from "./Comunicacao";
import NovoContrato from "./NovoContrato";
import FinanceiroView from "./Financeiro";
import { vencidoDoResumo } from "./recebimentos";
import { ConfiguracoesView, useConfig } from "./Configuracoes";
import { ETAPAS, PESOS, itemPercentual, precisaAlertaCompras, finObra, finTotais, agruparObras } from "./calculos";
import { viewParaHash, hashParaView, paiDe, useEstadoSessao } from "./rotas";
import MedicaoItem, { ChipMedicao, normMedicao, contagemMedicao } from "./MedicaoItem";
import MedicaoPrint from "./MedicaoPrint";
import CentralAvisos from "./CentralAvisos";
import RelatorioPrint, { RelatoriosHub } from "./Relatorios";
import { avisosDaObra } from "./avisos";
import { VERSAO_REGRAS, obraComTrava, liberacaoEtapa, liberacaoDesmarcar, liberacaoStatusFabricacao } from "./regrasEtapas";
import PortalObra from "./PortalObra.jsx";
import PortalCliente from "./PortalCliente.jsx";

// ─── CONSTANTS ───────────────────────────────────────────────────────────────
// Brand color (was navy #1a1a1a) — now charcoal black
const BRAND = "#1a1a1a";
const BRAND_BORDER = "#333333";
const BRAND_LIGHT = "#9ca3af";

// Etapas do item, com pesos (% concluído) e cores
const ETAPA_COLORS = {
  "Conf. Medidas": "#3b82f6",
  "Produção":      "#8b5cf6",
  "Instalação":    "#f97316",
  "Acabamentos":   "#10b981",
};
const STATUS_COLORS = {
  "Em andamento": "#3b82f6",
  "Aguardando":   "#f59e0b",
  "Concluído":    "#10b981",
  "Atrasado":     "#ef4444",
};
const STATUS_OPTIONS = ["Aguardando", "Em andamento", "Concluído", "Atrasado"];

// ─── BANDEIRAS MANUAIS ───────────────────────────────────────────────────────
// Além da bandeira automática de compras (acima), o escritório pendura bandeiras à mão na obra:
// vermelha (problema), azul (atenção/observação) e verde (liberado/ok).
const FLAG_CORES = {
  vermelha: { emoji: "🚩", label: "Vermelha", cor: "#dc2626" },
  azul:     { emoji: "🔵", label: "Azul",     cor: "#2563eb" },
  verde:    { emoji: "🟢", label: "Verde",    cor: "#16a34a" },
};
function novaFlag(cor) {
  return { id: "fl_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), cor, criadaEm: hoje() };
}

// ─── FINANCEIRO CONSOLIDADO ──────────────────────────────────────────────────
// O que ainda entra (a receber) e o que ainda sai (a pagar = orçado e não comprado, ver
// comprasTotais). `aEntregar` é o valor de obra ainda não executado — o saldo físico.
// Dias corridos entre a assinatura do contrato e hoje (a coluna TEMPO da planilha do escritório).
function diasDesdeContrato(o) {
  if (!o.dataContrato) return null;
  return Math.max(0, daysBetween(o.dataContrato, hoje()));
}
function corDias(d) { return d >= 90 ? "#dc2626" : d >= 30 ? "#f59e0b" : "#64748b"; }

function mkEtapas() {
  return Object.fromEntries(ETAPAS.map(e => [e, { feito: false, inicio: "", entrega: "" }]));
}

// ─── PREFERÊNCIAS DE TELA (localStorage) ─────────────────────────────────────
// Só preferências de exibição; nunca dados de obra. Falha em silêncio se o
// navegador bloquear o armazenamento (aba anônima, cookies restritos).
function lerPref(chave, padrao) {
  try { return localStorage.getItem(chave) ?? padrao; } catch { return padrao; }
}
function gravarPref(chave, valor) {
  try { localStorage.setItem(chave, valor); } catch { /* ignora */ }
}

// ─── PERSISTENCE ─────────────────────────────────────────────────────────────
// Migrate an item's etapas to the current shape { nome: {feito, inicio, entrega} }
function normEtapas(old) {
  const base = mkEtapas();
  if (old && typeof old === "object") {
    for (const nome of ETAPAS) {
      const v = old[nome];
      if (v && typeof v === "object") {
        base[nome] = { feito: !!v.feito, inicio: v.inicio || "", entrega: v.entrega || "" };
      } else if (typeof v === "boolean") {
        base[nome] = { feito: v, inicio: "", entrega: "" };
      }
    }
    // old "Concluído" → "Acabamentos"
    if (old["Concluído"] !== undefined && old["Acabamentos"] === undefined) {
      const v = old["Concluído"];
      base["Acabamentos"] = { feito: typeof v === "object" ? !!v.feito : !!v, inicio: "", entrega: "" };
    }
  }
  return base;
}

// Normalise an item to the current schema
function normItem(i) {
  return {
    ...i,
    inicio: i.inicio || "",                                   // own start date ("" = a definir)
    diasExec: Number.isFinite(i.diasExec) ? i.diasExec : 0,   // own duration (0 = a definir)
    desenho: i.desenho || "",                                 // technical drawing (data URI)
    etapas: normEtapas(i.etapas),
    // Medição (plano de corte) só existe depois que alguém mede — item antigo continua sem o campo.
    ...(i.medicao ? { medicao: normMedicao(i.medicao, i.qtd) } : {}),
  };
}

// Ensure an obra has the current-schema fields
function normObra(o) {
  return {
    ...o,
    equipes: o.equipes || [],
    // Chave do grupo forçada à mão. "" = agrupa sozinho pelo nome do cliente (ver chaveGrupo).
    grupo: o.grupo || "",
    dataLimiteEntrega: o.dataLimiteEntrega || "",
    material: o.material || { dataLimite: "", dataCompra: "", previsaoEntrega: "" },
    // valorTotal/valorRecebido/financeiroResumo são o espelho da tela Financeiro (recebimentos.js)
    // quando o contrato tem financeiro gerado; a obra só lê.
    dataContrato: o.dataContrato || "",
    // Bandeiras penduradas à mão (a automática de compras não fica aqui — é calculada)
    flags: (Array.isArray(o.flags) ? o.flags : [])
      .filter(f => f && FLAG_CORES[f.cor])
      .map(f => ({ id: f.id || novaFlag(f.cor).id, cor: f.cor, criadaEm: f.criadaEm || "" })),
    valorRecebido: Number.isFinite(o.valorRecebido) ? o.valorRecebido : 0,
    statusCompras: o.statusCompras || "Aguardando",
    statusFabricacao: o.statusFabricacao || "Aguardando",
    statusInstalacao: o.statusInstalacao || "Aguardando",
    // Compras por categoria: tipo, estoque e fornecedores (orçamento → compra → entrega + NF).
    // O formato antigo (previsto/realizado soltos) é convertido em normCompras.
    compras: normCompras(o.compras),
    // Ficha da obra (o que morava no cartão do Trello). Anexos e comentários NÃO ficam aqui:
    // são tabelas próprias (obra_anexos / obra_comentarios), ver AnexosObra e ComentariosObra.
    cadastro: normCadastro(o.cadastro),
    checklist: normChecklist(o.checklist),
    capa: o.capa && o.capa.path ? { anexoId: o.capa.anexoId || "", path: o.capa.path } : null,
    // Anexos já aplicados pela leitura com IA — avisa antes de somar o mesmo comprovante duas vezes.
    documentosLidos: normDocumentosLidos(o.documentosLidos),
    // Arquivada / em Excluídas + histórico com data e hora de cada passo (ArquivoObras.jsx).
    arquivo: normArquivo(o.arquivo),
    // Negociação do 💼 Comercial que virou esta obra ("" = cadastrada direto).
    origemComercial: typeof o.origemComercial === "string" ? o.origemComercial : "",
    // Obra cadastrada à mão nasce sem itens (entram depois pelo PDF) — e um registro sem
    // `itens` derrubava a carga de todas as obras.
    itens: (Array.isArray(o.itens) ? o.itens : []).map(normItem),
  };
}

// Checklist de abertura, com os itens que o escritório usava no Trello. Ids fixos porque
// normObra roda a cada carga: o padrão só entra quando a obra ainda não tem checklist.
const CHECKLIST_PADRAO = [
  { id: "ck_projeto", texto: "Anexado projeto e fotos" },
  { id: "ck_orcamento", texto: "Orçamento" },
  { id: "ck_contrato", texto: "Contrato assinado" },
  { id: "ck_perfis", texto: "Relação de perfis" },
  { id: "ck_vidro", texto: "Relação de vidro" },
  { id: "ck_acessorios", texto: "Relação de acessórios" },
  { id: "ck_compras", texto: "Enviar para compras" },
];
function normChecklist(c) {
  if (!Array.isArray(c)) return CHECKLIST_PADRAO.map(x => ({ ...x, feito: false, feitoEm: "" }));
  return c.filter(x => x && x.id).map(x => ({ id: x.id, texto: String(x.texto || ""), feito: !!x.feito, feitoEm: x.feitoEm || "" }));
}

// Reimportar o PDF de uma obra que já existe: troca itens e valor, e mais nada. Antes o objeto
// importado substituía a obra inteira e levava junto compras, financeiro, bandeiras, grupo e as
// etapas/datas de cada item. Item casa por id (o nº do item no orçamento); o que o usuário
// preencheu no item fica. Cabeçalho do PDF só preenche o que está vazio.
function mesclarImportacao(atual, lida) {
  const antigos = new Map((atual.itens || []).map(i => [i.id, i]));
  const itens = (lida.itens || []).map(n => {
    const a = antigos.get(n.id);
    if (!a) return n;
    return {
      ...n,
      etapas: a.etapas, inicio: a.inicio, diasExec: a.diasExec, obs: a.obs,
      ...(a.medicao ? { medicao: a.medicao } : {}),
      localizacao: a.localizacao || n.localizacao, desenho: a.desenho || n.desenho,
    };
  });
  const vazio = (campo) => atual[campo] || lida[campo] || "";
  return normObra({
    ...atual,
    cliente: vazio("cliente"), obra: vazio("obra"), cidade: vazio("cidade"), vendedor: vazio("vendedor"), data: vazio("data"),
    // Com o financeiro do contrato gerado, o valor é dele (Financeiro.jsx), não do PDF.
    valorTotal: atual.financeiroResumo ? atual.valorTotal : Number(lida.valorTotal) || atual.valorTotal || 0,
    itens,
  });
}

// ─── EQUIPES (TEAMS) ─────────────────────────────────────────────────────────
const EQUIPE_CORES = ["#3b82f6", "#8b5cf6", "#f97316", "#10b981", "#ef4444", "#0ea5e9", "#eab308", "#ec4899", "#14b8a6", "#6366f1"];

// ─── HELPERS ─────────────────────────────────────────────────────────────────
function addDays(dateStr, days) {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}
function daysBetween(a, b) {
  return Math.round((new Date(b) - new Date(a)) / 86400000);
}
function fmt(n) {
  return Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDate(d) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}
function parsePDFNumber(s) {
  return parseFloat(String(s).replace(/\./g, "").replace(",", ".")) || 0;
}
// ─── HELPERS DE DATA ─────────────────────────────────────────────────────────
const DOW_ABBR = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
function hojeISO() { return hoje(); }
// Relógio local, não toISOString(): às 21h no Brasil o ISO já é o dia seguinte.
function hoje() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
// "2025-06-25" → "25/06 (Qui)"
function fmtDiaSemana(dStr) {
  if (!dStr) return "";
  const [y, m, d] = dStr.split("-");
  const dow = DOW_ABBR[new Date(+y, +m - 1, +d).getDay()];
  return `${d}/${m} (${dow})`;
}

// ─── PROGRESS BAR ────────────────────────────────────────────────────────────
function ProgressBar({ value, height = 6 }) {
  const color = value >= 100 ? "#10b981" : value >= 60 ? "#3b82f6" : value >= 30 ? "#f59e0b" : "#e2e8f0";
  return (
    <div style={{ background: "#e2e8f0", borderRadius: 999, height, overflow: "hidden" }}>
      <div style={{ width: `${Math.min(value, 100)}%`, background: color, height: "100%", borderRadius: 999, transition: "width 0.4s" }} />
    </div>
  );
}

// Gráfico de pizza/rosca em SVG puro (sem lib — o projeto não tem nenhuma). `data`: [{ value, color }].
// `centro`: conteúdo livre desenhado no meio do anel (ex: valor total).
function PieChart({ data, size = 120, strokeWidth = 18, centro }) {
  const total = data.reduce((a, d) => a + (Number(d.value) || 0), 0);
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={strokeWidth} />
        {total > 0 && data.map((d, i) => {
          const frac = (Number(d.value) || 0) / total;
          if (frac <= 0) return null;
          const dash = frac * c;
          const el = (
            <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={d.color} strokeWidth={strokeWidth}
              strokeDasharray={`${dash} ${c - dash}`} strokeDashoffset={-offset} />
          );
          offset += dash;
          return el;
        })}
      </svg>
      {centro && (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", textAlign: "center" }}>
          {centro}
        </div>
      )}
    </div>
  );
}

// ─── BANDEIRAS DA OBRA ───────────────────────────────────────────────────────
// Mostra as bandeiras manuais (× remove) e um "+" que abre as três cores disponíveis.
// Fica dentro de cards clicáveis, por isso engole o clique.
function FlagsObra({ flags, onChange, size = 13 }) {
  const [escolhendo, setEscolhendo] = useState(false);
  const lista = flags || [];
  const add = (cor) => { onChange([...lista, novaFlag(cor)]); setEscolhendo(false); };
  const del = (id) => onChange(lista.filter(f => f.id !== id));
  const btn = { cursor: "pointer", borderRadius: 999, lineHeight: 1.4, fontSize: size, padding: "1px 7px", background: "#fff" };
  return (
    <div onClick={e => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
      {lista.map(f => {
        const c = FLAG_CORES[f.cor] || FLAG_CORES.vermelha;
        return (
          <span key={f.id} title={`Bandeira ${c.label}${f.criadaEm ? " · desde " + fmtDate(f.criadaEm) : ""}`}
            style={{ display: "inline-flex", alignItems: "center", gap: 2, background: c.cor + "14", border: `1px solid ${c.cor}44`, borderRadius: 999, padding: "1px 3px 1px 7px", fontSize: size, lineHeight: 1.4 }}>
            {c.emoji}
            <button onClick={() => del(f.id)} title="Remover bandeira"
              style={{ background: "none", border: "none", color: c.cor, cursor: "pointer", fontSize: size, lineHeight: 1, padding: "0 3px", fontWeight: 800 }}>×</button>
          </span>
        );
      })}
      {escolhendo ? (
        <>
          {Object.entries(FLAG_CORES).map(([cor, c]) => (
            <button key={cor} onClick={() => add(cor)} title={`Adicionar bandeira ${c.label}`}
              style={{ ...btn, border: `1px solid ${c.cor}66` }}>{c.emoji}</button>
          ))}
          <button onClick={() => setEscolhendo(false)} title="Cancelar"
            style={{ ...btn, border: "1px solid #e2e8f0", color: "#94a3b8", fontWeight: 800 }}>×</button>
        </>
      ) : (
        <button onClick={() => setEscolhendo(true)} title="Adicionar bandeira (vermelha, azul ou verde)"
          style={{ ...btn, border: "1px dashed #cbd5e1", color: "#94a3b8", fontWeight: 800 }}>+ ⚑</button>
      )}
    </div>
  );
}

// ─── PANORAMA FINANCEIRO ─────────────────────────────────────────────────────
// Consolidado das obras recebidas: quanto ainda entra, quanto ainda sai e quanto falta
// entregar em valor de obra. Recalcula a cada render — mudou um valor, muda aqui.
// Donut financeiro: com os valores ocultos vira só o anel cinza — as fatias entregariam a proporção.
function PieSigilo(props) {
  const { visivel } = useSigilo();
  return <PieChart {...props} data={visivel ? props.data : []} />;
}

function PanoramaFinanceiro({ obras }) {
  const { visivel } = useSigilo();
  const t = finTotais(obras);
  const blocos = [
    { label: "● Recebido",  value: t.recebido,  cor: "#10b981", sub: !visivel ? `${MASCARA} do contratado` : t.total ? `${Math.round(t.recebido / t.total * 100)}% do contratado` : "—" },
    { label: "● A Receber", value: t.aReceber,  cor: "#f59e0b", sub: "ainda entra no caixa" },
    { label: "● A Pagar",   value: t.aPagar,    cor: "#dc2626", sub: "orçado, ainda não comprado" },
    { label: "A Entregar",  value: t.aEntregar, cor: "#3b82f6", sub: "valor de obra não executado" },
  ];
  return (
    <div style={{ background: "#fff", borderRadius: 12, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.07)", borderLeft: "4px solid #c9a227", marginBottom: 24, display: "flex", gap: 28, alignItems: "center", flexWrap: "wrap" }}>
      <PieSigilo
        size={104} strokeWidth={15}
        data={[{ value: t.recebido, color: "#10b981" }, { value: t.aReceber, color: "#f59e0b" }]}
        centro={
          <>
            <div style={{ fontSize: 9, color: "#94a3b8", fontWeight: 700, textTransform: "uppercase" }}>Contratado</div>
            <div style={{ fontSize: 12, fontWeight: 800, color: "#1e293b" }}><Dinheiro v={t.total} /></div>
          </>
        }
      />
      <div style={{ display: "flex", gap: 26, flexWrap: "wrap", flex: 1 }}>
        {blocos.map(b => (
          <div key={b.label}>
            <div style={{ fontSize: 10, color: b.cor, fontWeight: 700, textTransform: "uppercase" }}>{b.label}</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: b.cor }}><Dinheiro v={b.value} /></div>
            <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>{b.sub}</div>
          </div>
        ))}
      </div>
      {t.emAlerta > 0 && (
        <div style={{ background: "#fee2e2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 999, padding: "4px 12px", fontSize: 12, fontWeight: 800 }}>
          🚩 {t.emAlerta} obra{t.emAlerta > 1 ? "s" : ""} com compras acima do que ainda vai receber
        </div>
      )}
      <div style={{ alignSelf: "flex-start" }}><OlhoFinanceiro /></div>
    </div>
  );
}

// ─── PDF PARSER (browser) ─────────────────────────────────────────────────────
// Extrai o texto (linha a linha, já filtrado de rodapé/lixo) de todas as páginas do PDF via pdf.js.
async function extractPdfLines(file) {
  const pdfjsLib = window.pdfjsLib;
  if (!pdfjsLib) throw new Error("pdf.js não carregado");

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdfDoc = await loadingTask.promise;

  let allLines = [];
  for (let p = 2; p <= pdfDoc.numPages; p++) {
    for (const line of await linhasDaPagina(await pdfDoc.getPage(p))) {
      if (line && !isJunk(line)) allLines.push(line);
    }
  }
  return allLines;
}

// O pdf.js devolve cada rótulo como um pedaço solto ("Tipo:" | "Qtd:" | "L:" …), e o parser
// procura a linha inteira "Tipo: Qtd: L: H: …" — juntar os pedaços com "\n" dava 0 itens em
// qualquer orçamento. Aqui os pedaços da mesma altura viram uma linha, da esquerda para a direita.
async function linhasDaPagina(page) {
  const content = await page.getTextContent();
  const pecas = content.items
    .filter(i => i.str && i.str.trim())
    .map(i => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5], h: Math.abs(i.transform[3]) || 8 }))
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const linhas = [];
  for (const p of pecas) {
    const l = linhas.find(l => Math.abs(l.y - p.y) <= Math.max(2, p.h * 0.4));
    if (l) l.pecas.push(p); else linhas.push({ y: p.y, pecas: [p] });
  }
  return linhas
    .sort((a, b) => b.y - a.y)
    .map(l => l.pecas.sort((a, b) => a.x - b.x).map(p => p.s).join(" ").replace(/\s+/g, " ").trim());
}

// Extração local por regex (usada hoje e como fallback do caminho com IA, abaixo).
async function parsePDFFile(file) {
  const allLines = await extractPdfLines(file);
  return parseObraLines(allLines, file.name);
}

// Monta o objeto "obra" completo (com defaults de app) a partir dos campos brutos
// devolvidos pela Edge Function de IA (parse-obra-pdf) ou pelo parser local.
function montarObraDeDados(dados, filename) {
  const num = String(dados.numero || filename.replace(/\D/g, "") || "");
  const itens = (dados.itens || []).map((it, i) => ({
    id: i + 1,
    tipo: it.tipo || "", descricao: it.descricao || "",
    perfil: it.perfil || "", acessorios: it.acessorios || "", vidro: it.vidro || "", localizacao: it.localizacao || "",
    qtd: Number(it.qtd) || 0, L: Number(it.L) || 0, H: Number(it.H) || 0,
    vlrUnt: Number(it.vlrUnt) || 0, vlrTotal: Number(it.vlrTotal) || 0,
    percentual: 0, obs: "", inicio: "", diasExec: 0, desenho: "", etapas: mkEtapas(),
  }));
  return {
    id: num, numero: num,
    cliente: dados.cliente || "", obra: dados.obra || "", cidade: dados.cidade || "",
    vendedor: dados.vendedor || "", data: dados.data || "", valorTotal: Number(dados.valorTotal) || 0,
    status: "Aguardando", dataInicio: "", dataLimiteEntrega: "",
    material: { dataLimite: "", dataCompra: "", previsaoEntrega: "" }, equipes: [], itens,
  };
}

// Caminho principal de importação: extrai o texto e manda pra Edge Function (IA) estruturar.
// Se a IA falhar por qualquer motivo (rede, function fora do ar, custo etc.), cai pro parser local.
async function parsePDFFileComIA(file) {
  const allLines = await extractPdfLines(file);
  try {
    const { data, error } = await supabase.functions.invoke("parse-obra-pdf", { body: { lines: allLines, filename: file.name } });
    if (error) {
      // Status ≠ 2xx: o motivo de verdade está no corpo da resposta, não no error.message genérico.
      let motivo = error.message;
      try { const corpo = await error.context.json(); if (corpo && corpo.error) motivo = corpo.error; } catch { /* sem corpo */ }
      throw new Error(motivo);
    }
    if (!data || data.error) throw new Error((data && data.error) || "resposta vazia da IA");
    const obra = montarObraDeDados(data, file.name);
    // Obra sem nenhum item quase sempre é resposta truncada/incompleta — melhor tentar o parser local.
    if (obra.itens.length === 0) throw new Error("IA não retornou itens");
    return obra;
  } catch (err) {
    console.warn("Importação via IA falhou, usando extração local:", err);
    const obra = parseObraLines(allLines, file.name);
    return { ...obra, _fallback: true, _motivo: String(err?.message || err) };
  }
}

const JUNK_RE = /©\sWvetro|https?:\/\/|comercial@|@esquadrias|\(41\)3442|^PEDIDO$|^CENTAURO ESQUADRIAS$|^\d+ \/ \d+$|^✉/i;
function isJunk(line) { return JUNK_RE.test(line.trim()); }

const HEADER_TYPE_LINE = "Tipo: Qtd: L: H: Vlr Unt: Vlr Total:";

function parseObraLines(allLines, filename) {
  const fullText = allLines.join("\n");

  const getField = (pattern) => {
    const m = fullText.match(new RegExp(pattern.source || pattern, 'm'));
    return m ? m[1].trim().split(/\s{2,}/)[0].trim() : "";
  };
  const getFieldM = (src) => {
    const m = fullText.match(new RegExp(src, 'm'));
    return m ? m[1].trim().split(/\s{2,}/)[0].trim() : "";
  };

  const numMatch = fullText.match(/Proposta\s+(\d+)/);
  const num = numMatch ? numMatch[1] : filename.replace(/\D/g, "");

  const valorMatch = fullText.match(/Valor Final:\s*R\$\s*([\d.,]+)/);
  const valorTotal = valorMatch ? parsePDFNumber(valorMatch[1]) : 0;

  const items = [];
  const headerIndices = allLines.reduce((acc, l, i) => {
    if (l.includes(HEADER_TYPE_LINE)) acc.push(i);
    return acc;
  }, []);

  for (const hi of headerIndices) {
    const prev = (offset) => (hi - offset >= 0 ? allLines[hi - offset] : "");
    const locLine = prev(1); const vidLine = prev(2);
    const acsLine = prev(3); const prfLine = prev(4);

    const localizacao = locLine.startsWith("Localização:") ? locLine.replace("Localização:", "").trim() : "";
    const vidro       = vidLine.startsWith("Vidro:")       ? vidLine.replace("Vidro:", "").trim()       : "";
    const acessorios  = acsLine.startsWith("Acessórios:")  ? acsLine.replace("Acessórios:", "").trim()  : "";
    const perfil      = prfLine.startsWith("Perfil:")      ? prfLine.replace("Perfil:", "").trim()       : "";

    const descLines = [];
    let j = hi - 5;
    while (j >= 0) {
      const line = allLines[j];
      if (/^(Vendedor:|Cliente:|Proposta|Cidade:|Endereço|Perfil:|Acessórios:|Vidro:|Localização:)/.test(line) || line.includes(HEADER_TYPE_LINE)) break;
      if (/^\d+$/.test(line)) break; // pure item number
      if (/[\d.,]+\s+[\d.,]+\s*$/.test(line) && line.split(/\s+/).length >= 5) break; // data line
      if (line) descLines.unshift(line);
      j--;
    }

    if (hi + 2 >= allLines.length) continue;
    const itemNumLine = allLines[hi + 1].trim();
    const dataLine    = allLines[hi + 2].trim();
    if (!/^\d+$/.test(itemNumLine)) continue;

    const tokens = dataLine.split(/\s+/);
    if (tokens.length < 5) continue;

    let tipo, qtd, L, H, vlrUnt, vlrTotal;
    try {
      if (/^\d+$/.test(tokens[0])) {
        tipo = ""; qtd = +tokens[0]; L = +tokens[1]; H = +tokens[2];
        vlrUnt = parsePDFNumber(tokens[3]); vlrTotal = parsePDFNumber(tokens[4]);
      } else {
        tipo = tokens[0]; qtd = +tokens[1]; L = +tokens[2]; H = +tokens[3];
        vlrUnt = parsePDFNumber(tokens[4]); vlrTotal = parsePDFNumber(tokens[5] || tokens[4]);
      }
    } catch { continue; }

    items.push({
      id: +itemNumLine, tipo, descricao: descLines.join(" ").trim(),
      perfil, acessorios, vidro, localizacao, qtd, L, H,
      vlrUnt, vlrTotal, percentual: 0, obs: "", inicio: "", diasExec: 0, desenho: "", etapas: mkEtapas()
    });
  }

  return {
    id: num, numero: num,
    cliente:   getField(/Cliente:\s*(.+?)(?:\n|$)/),
    obra:      getFieldM('Obra:\\s*(.*?)\\s*(?:Dt\\.Proposta|$)'),
    cidade:    getField(/Cidade:\s*(.+?)(?:\n|Telefone:|$)/),
    vendedor:  getField(/Vendedor:\s*(.+?)(?:\n|Telefone:|$)/),
    data:      getField(/Dt\.Proposta:\s*(.+?)(?:\n|$)/),
    valorTotal, status: "Aguardando", dataInicio: "", dataLimiteEntrega: "",
    material: { dataLimite: "", dataCompra: "", previsaoEntrega: "" }, equipes: [], itens: items
  };
}

// ─── GANTT VIEW ───────────────────────────────────────────────────────────────
// ─── SEÇÃO RECOLHÍVEL (tela da obra) ─────────────────────────────────────────
// Título + resumo de uma linha; o conteúdo só monta quando aberta (Compras fechada nem busca o
// estoque). Aberta/fechada é preferência de tela, lembrada por navegador — não é dado da obra.
// O ponto de partida vem de ⚙️ Configurações; o padrão entra na chave, então mudar a configuração
// vale de novo em todos os navegadores, por cima do que cada um tinha lembrado.
function Secao({ id, titulo, icone, resumo, foco = false, children }) {
  const { cfg } = useConfig();
  const padrao = cfg.secoesAbertas.includes(id);
  const chave = `obra.secao.${id}.${padrao ? "a" : "f"}`;
  const inicial = () => ({ chave, aberta: foco || lerPref(chave, padrao ? "1" : "0") === "1" });
  const [est, setEst] = useState(inicial);
  if (est.chave !== chave) setEst(inicial());   // configuração chegou/mudou: recomeça do padrão
  const aberta = est.aberta;
  const setAberta = v => setEst(e => ({ ...e, aberta: typeof v === "function" ? v(e.aberta) : v }));
  useEffect(() => { gravarPref(est.chave, est.aberta ? "1" : "0"); }, [est]);
  // Veio da central de avisos apontando esta seção: abre e rola até ela.
  const ref = useRef(null);
  useEffect(() => {
    if (!foco) return;
    setAberta(true);
    ref.current?.scrollIntoView({ block: "start" });
  }, [foco]);
  return (
    <div ref={ref} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, marginBottom: 10, scrollMarginTop: 8 }}>
      <div role="button" tabIndex={0} onClick={() => setAberta(a => !a)}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAberta(a => !a); } }}
        style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 16px", cursor: "pointer", userSelect: "none" }}>
        <span style={{ fontSize: 10, color: "#94a3b8", width: 10, display: "inline-block", transform: aberta ? "rotate(90deg)" : "none", transition: "transform .15s" }}>▶</span>
        <span style={{ fontSize: 15 }}>{icone}</span>
        <span style={{ fontWeight: 800, fontSize: 13.5, color: "#1a1a1a", whiteSpace: "nowrap" }}>{titulo}</span>
        <span style={{ marginLeft: "auto", fontSize: 12, color: "#64748b", textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{resumo}</span>
      </div>
      {aberta && <div style={{ borderTop: "1px solid #f1f5f9" }}>{children}</div>}
    </div>
  );
}

// Pendências da obra no cabeçalho (mesmas regras da Central de avisos). Sem documentos e
// agenda: aqui não há a lista de anexos de todas as obras nem a agenda, e o aviso sairia errado.
function ChipPendencias({ obra }) {
  const [aberto, setAberto] = useState(false);
  if (obra.status === "Concluído") return null;
  const lista = avisosDaObra(obra).filter(a => a.nivel !== "info" && a.area !== "docs" && a.area !== "agenda" && a.area !== "cronograma" && a.area !== "diario");
  if (!lista.length) return <span style={{ fontSize: 11.5, fontWeight: 700, color: "#16a34a" }}>✓ Sem pendências</span>;
  const criticos = lista.filter(a => a.nivel === "erro").length;
  const cor = criticos ? "#dc2626" : "#d97706";
  return (
    <div style={{ position: "relative" }}>
      <button onClick={() => setAberto(a => !a)}
        style={{ background: cor + "14", color: cor, border: `1px solid ${cor}55`, borderRadius: 999, padding: "5px 12px", fontSize: 12, fontWeight: 800, cursor: "pointer" }}>
        ⚠ {lista.length} pendência{lista.length > 1 ? "s" : ""}
      </button>
      {aberto && (
        <div style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 20, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,.12)", padding: "10px 14px", width: 360 }}>
          {lista.map((a, i) => (
            <div key={i} style={{ fontSize: 12, color: "#334155", padding: "3px 0", display: "flex", gap: 6 }}>
              <span style={{ color: a.nivel === "erro" ? "#dc2626" : "#d97706", fontWeight: 800 }}>{a.nivel === "erro" ? "✕" : "!"}</span>{a.texto}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Seção 📅 de obra sem cronograma: gera o modelo a partir dos itens (o mesmo do Cronograma geral).
// onCriar(comModelo, temVidros)
function CriarCronogramaObra({ obra, onCriar }) {
  const [perguntar, setPerguntar] = useState(false);
  const temItens = (obra.itens || []).length > 0;
  const comDatas = (obra.itens || []).filter(i => i.inicio).length;
  const btn = { border: "none", borderRadius: 8, padding: "9px 16px", fontWeight: 700, fontSize: 13, cursor: "pointer" };
  return (
    <div style={{ padding: 16, fontSize: 13, color: "#475569" }}>
      <div style={{ marginBottom: 12 }}>
        O cronograma é o planejamento da obra: as datas de cada item, a equipe de cada tarefa (que vai para o Calendário)
        e o diário de cada dia saem dele.
        {comDatas > 0 && <> As datas que já estavam nos itens ({comDatas}) entram como a <b>instalação</b> de cada um.</>}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button onClick={() => setPerguntar(true)} disabled={!temItens}
          title={temItens ? "Suprimentos / Produção / Instalação, uma tarefa por item, em sequência" : "Importe o PDF primeiro: o modelo sai dos itens"}
          style={{ ...btn, background: temItens ? "#0ea5e9" : "#e2e8f0", color: temItens ? "#fff" : "#94a3b8", cursor: temItens ? "pointer" : "not-allowed" }}>
          Criar cronograma a partir dos itens
        </button>
        <button onClick={() => onCriar?.(false)} style={{ ...btn, background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0" }}>Criar em branco</button>
      </div>
      <Modal open={perguntar} title="Esta obra contém vidros?" onClose={() => setPerguntar(false)}>
        <div style={{ fontSize: 13, color: "#475569", marginBottom: 18 }}>
          Se sim, um grupo "Vidros" será criado dentro de Suprimentos, junto com Metais e Acessórios.
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button onClick={() => { setPerguntar(false); onCriar?.(true, false); }} style={{ ...btn, background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0" }}>Não</button>
          <button onClick={() => { setPerguntar(false); onCriar?.(true, true); }} style={{ ...btn, background: "#0ea5e9", color: "#fff" }}>Sim</button>
        </div>
      </Modal>
    </div>
  );
}

// Checklist de abertura da obra. onChange(novaLista, textoDaAtividade?)
function ChecklistObra({ itens, onChange }) {
  const [novo, setNovo] = useState("");
  const lista = itens || [];
  const feitos = lista.filter(i => i.feito).length;
  const pct = lista.length ? Math.round(feitos / lista.length * 100) : 0;
  function alternar(it) {
    const feito = !it.feito;
    onChange(lista.map(x => x.id === it.id ? { ...x, feito, feitoEm: feito ? hoje() : "" } : x),
      `Checklist: ${feito ? "✓ marcou" : "desmarcou"} "${it.texto}"`);
  }
  function adicionar() {
    const t = novo.trim();
    if (!t) return;
    onChange([...lista, { id: "ck_" + Date.now().toString(36), texto: t, feito: false, feitoEm: "" }]);
    setNovo("");
  }
  function remover(it) {
    if (!window.confirm(`Tirar "${it.texto}" do checklist?`)) return;
    onChange(lista.filter(x => x.id !== it.id), `Checklist: tirou "${it.texto}"`);
  }
  return (
    <div style={{ padding: "12px 16px 16px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
        <span style={{ fontSize: 11, fontWeight: 800, color: "#64748b", width: 36 }}>{pct}%</span>
        <div style={{ flex: 1 }}><ProgressBar value={pct} height={6} /></div>
      </div>
      {lista.map(it => (
        <div key={it.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "5px 0" }}>
          <input type="checkbox" checked={it.feito} onChange={() => alternar(it)} style={{ width: 16, height: 16, accentColor: "#2563eb", cursor: "pointer" }} />
          <span onClick={() => alternar(it)} style={{ flex: 1, fontSize: 13, cursor: "pointer", color: it.feito ? "#94a3b8" : "#1e293b", textDecoration: it.feito ? "line-through" : "none" }}>{it.texto}</span>
          {it.feito && it.feitoEm && <span style={{ fontSize: 11, color: "#94a3b8" }}>{fmtDate(it.feitoEm)}</span>}
          <button onClick={() => remover(it)} title="Tirar do checklist"
            style={{ background: "none", border: "none", color: "#cbd5e1", fontSize: 15, cursor: "pointer", lineHeight: 1 }}>×</button>
        </div>
      ))}
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <input value={novo} onChange={e => setNovo(e.target.value)} onKeyDown={e => { if (e.key === "Enter") adicionar(); }} placeholder="Adicionar um item"
          style={{ flex: 1, border: "1px solid #e2e8f0", borderRadius: 7, padding: "6px 10px", fontSize: 12.5 }} />
        <button onClick={adicionar} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 7, padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Adicionar</button>
      </div>
    </div>
  );
}

// O planejamento da obra é o cronograma (seção 📅), não mais datas por item: `datasItens` é o
// período de cada item lido do cronograma e `cronogramaSlot` é o próprio editor, montado pelo App.
function GanttView({ obra, onChange, equipes, fornecedores = [], onAbrirDocEstoque, onEntradaEstoque, onAtividade, atividadeVersao = 0, itemAberto = null, onItemAberto, onImprimirMedicao, secaoFoco = null,
  cronograma = null, cronogramaSlot = null, portalSlot = null, cronogramaResumo = "", datasItens = {}, andamento = null, onCriarCronograma, onPassoArquivo, onAvisoCompra, onAbrirNegociacao, onAbrirFinanceiro }) {
  // Item expandido mora na view (#/obra/2729/item/5): voltar de outra tela reabre o mesmo item.
  const expandedId = itemAberto;
  const setExpandedId = (id) => onItemAberto?.(id);
  const [localObra, setLocalObra] = useState(obra);
  const [nAnexos, setNAnexos] = useState(null); // resumo da seção Anexos (conhecido quando ela abre)
  const [lendoAnexo, setLendoAnexo] = useState(null); // anexo aberto na leitura com IA
  const [capaUrl, setCapaUrl] = useState("");
  const { cfg } = useConfig();
  // Sem capa escolhida (★ nos anexos), a primeira foto da obra assume. Relê quando chega anexo novo.
  const [fotoCapa, setFotoCapa] = useState("");
  useEffect(() => {
    let cancel = false;
    fetchFotosCapa(obra.id).then(m => { if (!cancel) setFotoCapa(m[obra.id] || ""); });
    return () => { cancel = true; };
  }, [obra.id, atividadeVersao]);
  const capaPath = obra.capa?.path || fotoCapa;
  useEffect(() => { setNAnexos(null); }, [obra.id]);
  useEffect(() => {
    if (!capaPath) { setCapaUrl(""); return; }
    let cancel = false;
    urlsComCache([capaPath]).then(u => { if (!cancel) setCapaUrl(u[capaPath] || ""); }).catch(() => {});
    return () => { cancel = true; };
  }, [capaPath]);

  useEffect(() => { setLocalObra(obra); }, [obra]);

  const update = (updated) => {
    setLocalObra(updated);
    onChange(updated);
  };

  // Teams assigned to this obra
  const equipesObra = (localObra.equipes || []);
  // Equipe arquivada não entra em obra nova; a que já é líder continua aparecendo no chip acima.
  const equipesDisponiveis = equipes.filter(e => !equipesObra.includes(e.id) && !e.arquivada);
  function addEquipe(id) {
    if (!id || equipesObra.includes(id)) return;
    update({ ...localObra, equipes: [...equipesObra, id] });
  }
  function removeEquipe(id) {
    update({ ...localObra, equipes: equipesObra.filter(e => e !== id) });
  }

  function updateItem(id, field, value) {
    const updated = { ...localObra, itens: localObra.itens.map(i => i.id === id ? { ...i, [field]: value } : i) };
    update(updated);
  }
  function toggleEtapa(id, etapa) {
    // Obra nova: a etapa só marca com a anterior pronta (e a Produção, com o material comprado).
    const item = localObra.itens.find(i => i.id === id);
    const lib = item?.etapas?.[etapa]?.feito ? liberacaoDesmarcar(localObra, item, etapa) : liberacaoEtapa(localObra, item, etapa);
    if (!lib.ok) { window.alert(lib.motivo); return; }
    const updated = { ...localObra, itens: localObra.itens.map(i => i.id === id
      ? { ...i, etapas: { ...i.etapas, [etapa]: { ...i.etapas[etapa], feito: !i.etapas[etapa].feito } } }
      : i) };
    update(updated);
  }
  const totalPct = localObra.itens.length > 0
    ? Math.round(localObra.itens.reduce((a, i) => a + itemPercentual(i), 0) / localObra.itens.length)
    : 0;

  // "A Receber" nunca é gravado — sempre recalculado, pra nunca ficar inconsistente com os outros dois.
  const valorAReceber = Math.max(0, (localObra.valorTotal || 0) - (localObra.valorRecebido || 0));
  const resumoFin = localObra.financeiroResumo || null;
  const vencidoFin = vencidoDoResumo(resumoFin);
  const diasContrato = diasDesdeContrato(localObra);
  const compras = comprasTotais(localObra);
  const alertaCompras = precisaAlertaCompras(localObra);


  const cad = localObra.cadastro || {};
  const semAgenda = cronograma ? localObra.itens.filter(i => !datasItens[i.id]).length : 0;
  const fmtD = d => d ? `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}` : "";
  // Obra nova (regras de etapas) sempre mostra o chip de medição; a antiga só depois de medir.
  const precisaMedir = localObra.regrasEtapas === 2;
  const medicaoObra = localObra.itens.reduce((acc, i) => {
    const c = contagemMedicao(i);
    return { feitas: acc.feitas + c.feitas, total: acc.total + c.total };
  }, { feitas: 0, total: 0 });
  const checklist = localObra.checklist || [];
  const checkFeitos = checklist.filter(c => c.feito).length;
  const nomesEquipes = equipesObra.map(id => equipes.find(e => e.id === id)?.nome).filter(Boolean);

  // Os quatro status mudam na hora e deixam rastro na coluna de comentários.
  const ROTULO_STATUS = { status: "Status", statusCompras: "Compras", statusFabricacao: "Fabricação", statusInstalacao: "Instalação" };
  function mudarStatus(campo, valor) {
    if (localObra[campo] === valor) return;
    if (campo === "statusFabricacao") {
      const lib = liberacaoStatusFabricacao(localObra, valor);
      if (!lib.ok) { window.alert(lib.motivo); return; }
    }
    onAtividade?.(`${ROTULO_STATUS[campo]}: ${localObra[campo] || "—"} → ${valor}`);
    update({ ...localObra, [campo]: valor });
  }
  const campoData = { border: "1px solid #e2e8f0", borderRadius: 6, padding: "4px 8px", fontSize: 13, color: "#1e293b" };

  return (
    <div style={{ fontFamily: "'Segoe UI', sans-serif", color: "#1e293b" }}>
      {/* Cabeçalho da obra: quem é, onde é, como está */}
      <div style={{ background: "#fff", borderBottom: "1px solid #e2e8f0", padding: "12px 20px", display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
        {capaUrl && <img src={capaUrl} alt="" style={{ width: cfg.capaObra, height: Math.round(cfg.capaObra * 3 / 4), objectFit: "cover", borderRadius: 8, border: "1px solid #e2e8f0", flexShrink: 0 }} />}
        <div style={{ flex: "1 1 280px", minWidth: 0 }}>
          <div style={{ fontSize: 11, color: "#94a3b8", fontWeight: 700, textTransform: "uppercase" }}>
            Proposta #{localObra.numero}{cad.lojaFaturamento ? ` · ${cad.lojaFaturamento}` : ""}
            {localObra.origemComercial && (
              <button onClick={() => onAbrirNegociacao?.(localObra.origemComercial)} title="Abrir a negociação que virou esta obra"
                style={{ marginLeft: 8, background: "#f0fdf4", color: "#166534", border: "1px solid #bbf7d0", borderRadius: 999, padding: "0 8px", fontSize: 10.5, fontWeight: 800, cursor: "pointer", textTransform: "none" }}>
                ↩ veio de {localObra.origemComercial}
              </button>
            )}
          </div>
          <div style={{ fontWeight: 800, fontSize: 16, color: BRAND }}>{localObra.obra || localObra.cliente}</div>
          <div style={{ fontSize: 12, color: "#64748b" }}>
            {[localObra.obra ? localObra.cliente : "", cad.enderecoObra, localObra.cidade].filter(Boolean).join(" · ")}
          </div>
        </div>

        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ minWidth: 150 }}>
            <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 4 }}>Progresso — {totalPct}%</div>
            <ProgressBar value={totalPct} height={8} />
          </div>
          <div style={{ fontWeight: 800, color: "#c9a227", fontSize: 15 }}><Dinheiro v={localObra.valorTotal} /></div>
          <div>
            <label style={{ fontSize: 11, color: "#94a3b8", display: "block", marginBottom: 2 }}>Status</label>
            <select value={localObra.status} onChange={e => mudarStatus("status", e.target.value)}
              style={{ ...campoData, color: STATUS_COLORS[localObra.status] || "#64748b", fontWeight: 700 }}>
              {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label style={{ fontSize: 11, color: "#94a3b8", display: "block", marginBottom: 2 }}>Início</label>
            <input type="date" value={localObra.dataInicio || ""}
              onChange={e => update({ ...localObra, dataInicio: e.target.value })} style={campoData} />
          </div>
          <div>
            <label style={{ fontSize: 11, color: "#94a3b8", display: "block", marginBottom: 2 }}>Limite Entrega</label>
            <input type="date" value={localObra.dataLimiteEntrega || ""}
              onChange={e => update({ ...localObra, dataLimiteEntrega: e.target.value })} style={campoData} />
          </div>
          {andamento && andamento.atrasoDias > 0 && localObra.status !== "Concluído" && (
            <span title={`${andamento.atrasadas.length} tarefa(s) atrasada(s) no cronograma. No ritmo atual termina em ${andamento.projetado.toLocaleDateString("pt-BR")}.`}
              style={{ background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 999, padding: "5px 12px", fontSize: 12, fontWeight: 800 }}>
              ⏱ ~{andamento.atrasoDias} dia{andamento.atrasoDias > 1 ? "s" : ""} de atraso
            </span>
          )}
          <ChipPendencias obra={localObra} />
          {onPassoArquivo && !localObra.arquivo?.estado && <AcoesArquivo obra={localObra} onPasso={onPassoArquivo} />}
        </div>
        {onPassoArquivo && localObra.arquivo?.estado && <AcoesArquivo obra={localObra} onPasso={onPassoArquivo} />}
      </div>

      <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap", padding: "16px 20px" }}>
        {/* Esquerda: seções recolhíveis. Itens, Compras e Financeiro só abrem no clique. */}
        <div style={{ flex: "999 1 600px", minWidth: 0 }}>
          <Secao id="cadastro" foco={secaoFoco === "cadastro"} titulo="Cadastro do cliente" icone="🪪"
            resumo={[cad.contatoNome, cad.telefones].filter(Boolean).join(" · ") || "a preencher"}>
            <div style={{ padding: 16 }}>
              <CadastroObra obra={localObra} onChange={update} comLinks />
            </div>
          </Secao>

          <Secao id="anexos" foco={secaoFoco === "anexos"} titulo="Anexos" icone="📎"
            resumo={nAnexos === null ? "" : nAnexos === 0 ? "nenhum arquivo" : `${nAnexos} arquivo${nAnexos === 1 ? "" : "s"}`}>
            <div style={{ padding: 16 }}>
              <AnexosObra obraId={obra.id} capa={localObra.capa} recarregar={atividadeVersao}
                onCapa={c => update({ ...localObra, capa: c })}
                onAtividade={onAtividade} onContagem={l => setNAnexos(l.length)}
                lidos={localObra.documentosLidos} onLerIA={setLendoAnexo} />
            </div>
          </Secao>
          {lendoAnexo && (
            <LeituraIA obra={localObra} anexo={lendoAnexo} onFechar={() => setLendoAnexo(null)}
              onAplicar={(nova, atividade) => { update(nova); onAtividade?.(atividade); setLendoAnexo(null); }} />
          )}

          <Secao id="checklist" foco={secaoFoco === "checklist"} titulo="Checklist de abertura" icone="☑️" resumo={`${checkFeitos}/${checklist.length}`}>
            <ChecklistObra itens={checklist}
              onChange={(ck, atividade) => { update({ ...localObra, checklist: ck }); if (atividade) onAtividade?.(atividade); }} />
          </Secao>

          <Secao id="cronograma" foco={secaoFoco === "cronograma"} titulo="Cronograma" icone="📅"
            resumo={cronograma ? cronogramaResumo : "sem cronograma"}>
            {cronograma ? cronogramaSlot : <CriarCronogramaObra obra={localObra} onCriar={onCriarCronograma} />}
          </Secao>

          {portalSlot && (
            <Secao id="portal" foco={secaoFoco === "portal"} titulo="Portal do cliente" icone="🌐" resumo="acesso, conversa e sugestões de data">
              {portalSlot}
            </Secao>
          )}

          <Secao id="itens" foco={secaoFoco === "itens"} titulo="Itens" icone="🪟"
            resumo={localObra.itens.length === 0 ? "sem itens" : `${localObra.itens.length} ite${localObra.itens.length === 1 ? "m" : "ns"} · ${totalPct}%${semAgenda ? ` · ${semAgenda} fora do cronograma` : ""}`}>
            {obraComTrava(localObra) && localObra.itens.length > 0 && (
              <div style={{ background: "#eff6ff", borderBottom: "1px solid #bfdbfe", padding: "8px 20px", fontSize: 12, color: "#1e40af" }}>
                🔒 Etapas em sequência: <b>Conf. Medidas</b> libera com o item medido · <b>Produção</b> com Conf. Medidas feita e o material
                comprado com previsão de entrega (seção Compras) · <b>Instalação</b> depois da Produção · <b>Acabamentos</b> depois da Instalação.
              </div>
            )}
            {localObra.itens.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 20px", borderBottom: "1px solid #e2e8f0", background: "#fff", flexWrap: "wrap" }}>
                <span style={{ fontSize: 12, color: "#475569" }}>
                  📐 Medição: <b style={{ color: medicaoObra.feitas >= medicaoObra.total ? "#16a34a" : "#b45309" }}>{medicaoObra.feitas}/{medicaoObra.total}</b> unidades medidas
                  <span style={{ color: "#94a3b8" }}> · abra o item para lançar as medidas</span>
                </span>
                <button onClick={() => onImprimirMedicao?.("branco")} title="Folha em branco para anotar as medidas na obra"
                  style={{ marginLeft: "auto", background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 7, padding: "6px 12px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>🖨 Ordem de medição (em branco)</button>
                <button onClick={() => onImprimirMedicao?.("preenchida")} title="Folha com as medidas lançadas"
                  style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 7, padding: "6px 12px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>🖨 Ordem de medição (preenchida)</button>
              </div>
            )}
            {localObra.itens.length === 0 && (
              <div style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0", padding: "10px 20px", fontSize: 13, color: "#475569" }}>
                📄 Esta obra ainda não tem itens. Importe o PDF do orçamento pelo menu <b>☰ → Importar PDF</b> — com o mesmo nº de
                proposta (#{localObra.numero}) os itens entram aqui e o cadastro, os anexos e os comentários ficam como estão.
              </div>
            )}
      {/* Lista de itens — as datas vêm do cronograma */}
      <div>
        <div>
          <div style={{ display: "flex", background: "#1a1a1a", color: "#fff", padding: "8px 14px", fontSize: 12, fontWeight: 700, gap: 8 }}>
            <span style={{ flex: 1 }}>Item / Descrição</span>
            <span style={{ width: 150, textAlign: "center" }}>No cronograma</span>
            <span style={{ width: 50, textAlign: "center" }}>Qtd</span>
            <span style={{ width: 60, textAlign: "center" }}>%</span>
          </div>

          {/* Item rows */}
          {localObra.itens.map((item, idx) => {
            const per = datasItens[item.id];
            const pct = itemPercentual(item);
            const expanded = expandedId != null && String(expandedId) === String(item.id);

            return (
              <div key={item.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                <div onClick={() => setExpandedId(expanded ? null : item.id)}
                  style={{ display: "flex", background: expanded ? "#f0f7ff" : idx % 2 === 0 ? "#fff" : "#fafafa", minHeight: 36, padding: "7px 14px", gap: 8, alignItems: "center", cursor: "pointer" }}>
                    <div style={{ flex: 1, overflow: "hidden" }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "#1a1a1a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        <span style={{ color: "#94a3b8", marginRight: 6 }}>#{item.id}</span>
                        {item.tipo && <span style={{ color: "#c9a227", marginRight: 4 }}>{item.tipo}</span>}
                        {item.descricao}
                        {(item.medicao || precisaMedir) && <ChipMedicao item={item} />}
                      </div>
                      <div style={{ fontSize: 10, color: "#94a3b8", marginTop: 1 }}>
                        {item.L}×{item.H}mm · {item.qtd}un{item.localizacao ? ` · ${item.localizacao}` : ""}
                      </div>
                    </div>
                    <div style={{ width: 150, textAlign: "center", fontSize: 11 }}
                      title={per ? Object.entries(per.porEtapa).map(([e, d]) => `${e}: ${fmtD(d.inicio)} → ${fmtD(d.termino)}`).join("\n") : ""}>
                      {per ? <span style={{ color: "#334155", fontWeight: 600 }}>{fmtD(per.inicio)} → {fmtD(per.termino)}</span>
                        : <span style={{ color: cronograma ? "#f59e0b" : "#cbd5e1", fontWeight: 700 }}>{cronograma ? "fora do cronograma" : "—"}</span>}
                    </div>
                    <div style={{ width: 50, textAlign: "center", fontWeight: 800, fontSize: 14 }}>{item.qtd}</div>
                    <div style={{ width: 60, textAlign: "center" }}>
                      <div style={{ fontWeight: 800, fontSize: 13, color: pct >= 100 ? "#10b981" : BRAND }}>{pct}%</div>
                      <ProgressBar value={pct} height={4} />
                    </div>
                </div>

                {expanded && (
                  <div style={{ background: "#f8fafc", borderTop: "1px solid #e2e8f0", padding: "16px 20px", display: "flex", gap: 20, flexWrap: "wrap" }}>
                    <div style={{ background: "#fff", borderRadius: 10, padding: 14, border: "1px solid #e2e8f0", width: 180 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", marginBottom: 8 }}>Desenho</div>
                      {item.desenho
                        ? <img src={item.desenho} alt={`Desenho ${item.tipo || item.id}`} style={{ width: "100%", borderRadius: 6, border: "1px solid #e2e8f0", display: "block" }} />
                        : <div style={{ fontSize: 12, color: "#94a3b8", fontStyle: "italic", padding: "20px 0", textAlign: "center" }}>sem desenho</div>}
                    </div>
                    <div style={{ background: "#fff", borderRadius: 10, padding: 14, border: "1px solid #e2e8f0", minWidth: 200, fontSize: 12 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", marginBottom: 8 }}>Especificações</div>
                      {[["Dimensões", `${item.L} × ${item.H} mm`], ["Qtd", item.qtd], ["Perfil", item.perfil], ["Acessórios", item.acessorios], ["Vidro", item.vidro || "—"], ["Localização", item.localizacao || "—"], ["Vlr Unit.", <Dinheiro v={item.vlrUnt} />], ["Vlr Total", <Dinheiro v={item.vlrTotal} />]].map(([l, v]) => (
                        <div key={l} style={{ display: "flex", gap: 8, marginBottom: 4 }}>
                          <span style={{ color: "#64748b", minWidth: 80 }}>{l}</span>
                          <span style={{ fontWeight: 600 }}>{v}</span>
                        </div>
                      ))}
                    </div>

                    <div style={{ background: "#fff", borderRadius: 10, padding: 14, border: "1px solid #e2e8f0", minWidth: 300 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", marginBottom: 8, display: "flex", justifyContent: "space-between" }}>
                        <span>Etapas</span>
                        <span style={{ color: BRAND }}>{pct}%</span>
                      </div>
                      {ETAPAS.map(etapa => {
                        const e = (item.etapas || {})[etapa] || { feito: false, inicio: "", entrega: "" };
                        const lib = e.feito ? liberacaoDesmarcar(localObra, item, etapa) : liberacaoEtapa(localObra, item, etapa);
                        return (
                          <div key={etapa} onClick={ev => ev.stopPropagation()}
                            style={{ padding: "8px 10px", borderRadius: 7, background: e.feito ? ETAPA_COLORS[etapa] + "14" : "#f8fafc", border: `1px solid ${e.feito ? ETAPA_COLORS[etapa] + "55" : "#e2e8f0"}`, marginBottom: 6 }}>
                            <label title={lib.ok ? "" : lib.motivo} style={{ display: "flex", alignItems: "center", gap: 8, cursor: lib.ok ? "pointer" : "not-allowed", fontSize: 12, marginBottom: 6 }}>
                              <input type="checkbox" checked={e.feito} disabled={!lib.ok} onChange={() => toggleEtapa(item.id, etapa)} style={{ accentColor: ETAPA_COLORS[etapa] }} />
                              <span style={{ fontWeight: 700, color: e.feito ? ETAPA_COLORS[etapa] : "#64748b" }}>{!lib.ok && !e.feito ? "🔒 " : ""}{etapa}</span>
                              <span style={{ marginLeft: "auto", fontSize: 10, fontWeight: 700, color: "#94a3b8" }}>{PESOS[etapa]}%</span>
                            </label>
                            {!lib.ok && !e.feito && (
                              <div style={{ fontSize: 10.5, color: "#b45309", margin: "-2px 0 6px 22px", lineHeight: 1.35 }}>{lib.motivo}</div>
                            )}
                            {per?.porEtapa?.[etapa] && (
                              <div style={{ fontSize: 10.5, color: "#64748b", marginLeft: 22 }}>
                                📅 {fmtD(per.porEtapa[etapa].inicio)} → {fmtD(per.porEtapa[etapa].termino)} <span style={{ color: "#94a3b8" }}>(cronograma)</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <MedicaoItem item={item} onChange={m => updateItem(item.id, "medicao", m)} />

                    <div style={{ background: "#fff", borderRadius: 10, padding: 14, border: "1px solid #e2e8f0", minWidth: 240, display: "flex", flexDirection: "column", gap: 12 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: "#1a1a1a", textTransform: "uppercase", borderBottom: "1px solid #e2e8f0", paddingBottom: 6 }}>Andamento deste item</div>
                      <div style={{ fontSize: 12, color: "#475569" }}>
                        {per ? <>📅 {fmtD(per.inicio)} → {fmtD(per.termino)} no cronograma</>
                          : cronograma ? <span style={{ color: "#b45309" }}>Este item não tem tarefa no cronograma da obra.</span>
                          : <span style={{ color: "#94a3b8" }}>As datas saem do cronograma da obra (seção 📅 Cronograma).</span>}
                      </div>
                      <div>
                        <div style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", marginBottom: 4 }}>% Concluído (calculado pelas etapas)</div>
                        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
                          <span style={{ fontWeight: 800, fontSize: 18, color: pct >= 100 ? "#10b981" : BRAND }}>{pct}%</span>
                          <span style={{ fontSize: 11, color: "#94a3b8" }}>marque as etapas concluídas para somar</span>
                        </div>
                        <ProgressBar value={pct} height={6} />
                      </div>
                      <div>
                        <div style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", marginBottom: 4 }}>Localização</div>
                        <input type="text" placeholder="Ex: Bloco A, Apto 101..." value={item.localizacao || ""}
                          onClick={e => e.stopPropagation()}
                          onChange={e => updateItem(item.id, "localizacao", e.target.value)}
                          style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 7, padding: "6px 10px", fontSize: 12, boxSizing: "border-box" }} />
                      </div>
                      <div>
                        <div style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", marginBottom: 4 }}>Observações</div>
                        <textarea rows={2} value={item.obs || ""} onClick={e => e.stopPropagation()}
                          onChange={e => updateItem(item.id, "obs", e.target.value)}
                          style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 7, padding: "6px 10px", fontSize: 12, resize: "vertical", boxSizing: "border-box" }} />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <div style={{ display: "flex", background: "#1a1a1a", color: "#fff", padding: "10px 14px", fontSize: 12, gap: 20 }}>
            <span style={{ flex: 1, fontWeight: 700 }}>{localObra.itens.length} itens · Progresso: {totalPct}%</span>
            <span style={{ fontWeight: 700, color: "#c9a227" }}><Dinheiro v={localObra.valorTotal} /></span>
          </div>
        </div>
      </div>
          </Secao>

          <Secao id="compras" foco={secaoFoco === "compras"} titulo="Compras" icone="🛒"
            resumo={<>{localObra.statusCompras}{alertaCompras && <span style={{ color: "#dc2626", fontWeight: 800 }}> · 🚩 a comprar acima do a receber</span>}</>}>
            <div style={{ padding: "12px 16px 16px" }}>
              {alertaCompras && (
                <div style={{ marginBottom: 10 }}>
                  <span style={{ background: "#fee2e2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 999, padding: "2px 10px", fontSize: 11, fontWeight: 800 }}>
                    🚩 Orçado e ainda não comprado (<Dinheiro v={compras.aComprar} />) é mais do que ainda vai receber (<Dinheiro v={valorAReceber} />)
                  </span>
                </div>
              )}
              <ComprasObra compras={localObra.compras} sugestoes={fornecedores}
                onChange={c => update({ ...localObra, compras: c })}
                onEntradaEstoque={onEntradaEstoque} onAbrirDocEstoque={onAbrirDocEstoque} onAtividade={onAtividade}
                onAvisoCompra={onAvisoCompra && (aviso => onAvisoCompra({ ...aviso, obraId: obra.id }))} />
              <SaidasEstoqueObra obraId={obra.id} onAbrirDoc={onAbrirDocEstoque} />
            </div>
          </Secao>

          <Secao id="financeiro" foco={secaoFoco === "financeiro"} titulo="Financeiro" icone="💰"
            resumo={<>Recebido <Dinheiro v={localObra.valorRecebido || 0} /> · A receber <Dinheiro v={valorAReceber} /></>}>
            <div style={{ padding: 16, display: "flex", gap: 28, alignItems: "center", flexWrap: "wrap" }}>
              <PieSigilo
                size={104} strokeWidth={15}
                data={[
                  { value: localObra.valorRecebido || 0, color: "#10b981" },
                  { value: valorAReceber, color: "#f59e0b" },
                ]}
                centro={
                  <>
                    <div style={{ fontSize: 9, color: "#94a3b8", fontWeight: 700, textTransform: "uppercase" }}>Total</div>
                    <div style={{ fontSize: 12, fontWeight: 800, color: "#1e293b" }}><Dinheiro v={localObra.valorTotal} /></div>
                  </>
                }
              />
              <div style={{ display: "flex", gap: 22, alignItems: "flex-start", flexWrap: "wrap" }}>
                <div style={{ alignSelf: "center" }}><OlhoFinanceiro /></div>
                <div>
                  <div style={{ fontSize: 10, color: "#10b981", fontWeight: 700, textTransform: "uppercase" }}>● Recebido</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: "#10b981" }}><Dinheiro v={localObra.valorRecebido || 0} /></div>
                </div>
                <div>
                  <div style={{ fontSize: 10, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase" }}>● A Receber</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: "#f59e0b" }}><Dinheiro v={valorAReceber} /></div>
                </div>
                <div>
                  <div style={{ fontSize: 10, color: "#dc2626", fontWeight: 700, textTransform: "uppercase" }}>● A Pagar</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: "#dc2626" }}><Dinheiro v={compras.aComprar} /></div>
                </div>
                <div>
                  <label style={{ fontSize: 10, color: "#94a3b8", display: "block", marginBottom: 2 }}>Data do Contrato</label>
                  <input type="date" value={localObra.dataContrato || ""}
                    onChange={e => update({ ...localObra, dataContrato: e.target.value })}
                    style={campoData} />
                  <div style={{ fontSize: 11, fontWeight: 800, marginTop: 3, color: diasContrato === null ? "#94a3b8" : corDias(diasContrato) }}
                    title="Dias corridos desde a data do contrato">
                    {diasContrato === null ? "— sem data de contrato" : `⏱ ${diasContrato} dia${diasContrato === 1 ? "" : "s"} desde o contrato`}
                  </div>
                </div>
                {resumoFin && (
                  <div>
                    <div style={{ fontSize: 10, color: "#dc2626", fontWeight: 700, textTransform: "uppercase" }}>● Vencido</div>
                    <div style={{ fontSize: 16, fontWeight: 800, color: vencidoFin.vencido ? "#dc2626" : "#cbd5e1" }}>
                      {vencidoFin.vencido ? <Dinheiro v={vencidoFin.vencido} /> : "—"}
                    </div>
                    {vencidoFin.qtd > 0 && <div style={{ fontSize: 11, color: "#dc2626" }}>{vencidoFin.qtd} parcela(s)</div>}
                  </div>
                )}
                <div>
                  <label style={{ fontSize: 10, color: "#94a3b8", display: "block", marginBottom: 4 }}>Bandeiras</label>
                  <FlagsObra flags={localObra.flags} onChange={fs => update({ ...localObra, flags: fs })} />
                </div>
              </div>
            </div>
            {/* Espelho do Financeiro: aqui só se lê. Valor e recebimentos mudam na tela Financeiro. */}
            <div style={{ padding: "0 16px 16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
                <div style={{ fontSize: 12, color: "#475569" }}>
                  {resumoFin
                    ? [resumoFin.forma, resumoFin.condicao].filter(Boolean).join(" · ") || "Contrato sem forma de pagamento informada"
                    : "Financeiro do contrato ainda não gerado — os valores acima são os antigos da obra."}
                </div>
                {onAbrirFinanceiro && <button onClick={() => onAbrirFinanceiro(obra.id)}
                  style={{ marginLeft: "auto", background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 7, padding: "6px 12px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>
                  💰 {resumoFin ? "Abrir no Financeiro" : "Gerar no Financeiro"}</button>}
              </div>
              {resumoFin?.parcelas?.length > 0 && (
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                  <thead><tr style={{ background: "#f1f5f9", color: "#475569" }}>
                    {["Parcela", "Vencimento", "Valor", "Saldo"].map(h => <th key={h} style={{ padding: "5px 8px", textAlign: h === "Valor" || h === "Saldo" ? "right" : "left", fontWeight: 700 }}>{h}</th>)}
                  </tr></thead>
                  <tbody>
                    {resumoFin.parcelas.map(p => {
                      const vencida = p.saldo > 0.004 && p.vencimento && p.vencimento < hoje();
                      return (
                        <tr key={p.id} style={{ borderBottom: "1px solid #f1f5f9", color: p.saldo <= 0.004 ? "#94a3b8" : vencida ? "#b91c1c" : "#1e293b" }}>
                          <td style={{ padding: "5px 8px", fontWeight: 600 }}>{p.descricao}</td>
                          <td style={{ padding: "5px 8px" }}>{fmtDate(p.vencimento)}{vencida && " · vencida"}</td>
                          <td style={{ padding: "5px 8px", textAlign: "right" }}><Dinheiro v={p.valor} /></td>
                          <td style={{ padding: "5px 8px", textAlign: "right", fontWeight: 700 }}>{p.saldo <= 0.004 ? "paga" : <Dinheiro v={p.saldo} />}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </Secao>

          <Secao id="equipe" foco={secaoFoco === "equipe"} titulo="Equipe e status" icone="👷"
            resumo={nomesEquipes.length ? nomesEquipes.join(", ") : "sem equipe definida"}>
            <div style={{ padding: "12px 16px 16px", display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontSize: 11, color: "#94a3b8", fontWeight: 700, textTransform: "uppercase" }}>Equipe Responsável:</span>
                {equipesObra.length === 0 && (
                  <span style={{ fontSize: 13, color: "#94a3b8", fontStyle: "italic" }}>Nenhuma equipe definida</span>
                )}
                {equipesObra.map(id => {
                  const eq = equipes.find(e => e.id === id);
                  if (!eq) return null;
                  return (
                    <span key={id} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: eq.cor + "1a", color: eq.cor, border: `1px solid ${eq.cor}55`, borderRadius: 999, padding: "4px 6px 4px 12px", fontSize: 13, fontWeight: 700 }}>
                      {eq.nome}
                      {eq.integrantes.length > 0 && (
                        <span style={{ fontWeight: 500, fontSize: 12, opacity: 0.85 }}>— {eq.integrantes.join(" + ")}</span>
                      )}
                      <button onClick={() => removeEquipe(id)} title="Remover"
                        style={{ background: eq.cor, color: "#fff", border: "none", borderRadius: "50%", width: 18, height: 18, fontSize: 12, lineHeight: "16px", cursor: "pointer", marginLeft: 2 }}>×</button>
                    </span>
                  );
                })}
                {equipes.length === 0 ? (
                  <span style={{ fontSize: 12, color: "#94a3b8" }}>(cadastre equipes na tela inicial em "Equipes")</span>
                ) : equipesDisponiveis.length > 0 && (
                  <select value="" onChange={e => addEquipe(e.target.value)}
                    style={{ border: "1px dashed #c9a227", color: "#c9a227", background: "#fffbeb", borderRadius: 8, padding: "5px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                    <option value="">+ Adicionar Equipe</option>
                    {equipesDisponiveis.map(eq => <option key={eq.id} value={eq.id}>{eq.nome}</option>)}
                  </select>
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "8px 20px" }}>
                {[
                  { label: "Compras", field: "statusCompras" },
                  { label: "Fabricação", field: "statusFabricacao" },
                  { label: "Instalação", field: "statusInstalacao" },
                  { label: "Geral", field: "status" },
                ].map(({ label, field }) => {
                  const cor = STATUS_COLORS[localObra[field]] || "#94a3b8";
                  return (
                    <div key={field} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 11, color: "#64748b", width: 72 }}>{label}</span>
                      <select value={localObra[field]} onChange={e => mudarStatus(field, e.target.value)}
                        style={{ background: cor + "22", color: cor, border: `1px solid ${cor}55`, borderRadius: 999, padding: "1px 8px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
                        {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          </Secao>
        </div>

        {/* Direita: comentários e atividade, como no Trello */}
        <div style={{ flex: "1 1 320px", minWidth: 280, position: "sticky", top: 12 }}>
          <ComentariosObra obraId={obra.id} recarregar={atividadeVersao} />
        </div>
      </div>
    </div>
  );
}

// ─── PRINT VIEW ───────────────────────────────────────────────────────────────
function PrintView({ obra, onBack }) {
  const { visivel } = useSigilo();
  return (
    <div style={{ fontFamily: "'Segoe UI', sans-serif", padding: 32, maxWidth: 960, margin: "0 auto", color: "#1e293b" }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 20 }}>
        <div>
          <div style={{ fontSize: 20, fontWeight: 800, color: "#1a1a1a" }}>CENTAURO ESQUADRIAS</div>
          <div style={{ fontSize: 12, color: "#64748b" }}>Nota de Serviço — Pedido #{obra.numero}</div>
        </div>
        <div style={{ textAlign: "right", fontSize: 12, color: "#64748b" }}>
          <div>{obra.data}</div><div>{obra.vendedor}</div>
        </div>
      </div>
      <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: 12, marginBottom: 20, fontSize: 12 }}>
        <b>Cliente:</b> {obra.cliente} &nbsp;|&nbsp; <b>Obra:</b> {obra.obra} &nbsp;|&nbsp; <b>Cidade:</b> {obra.cidade}
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
        <thead>
          <tr style={{ background: "#1a1a1a", color: "#fff" }}>
            {["#", "Tipo", "Descrição", "Qtd", "L(mm)", "H(mm)", "Localização", "Etapa", "%", "Obs"].map(h => (
              <th key={h} style={{ padding: "7px 8px", textAlign: "left", fontWeight: 600 }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {obra.itens.map((item, i) => {
            const feitas = ETAPAS.filter(e => (item.etapas || {})[e] && item.etapas[e].feito);
            const etapaAtual = feitas.length ? feitas[feitas.length - 1] : "—";
            const pct = itemPercentual(item);
            return (
              <tr key={item.id} style={{ background: i % 2 === 0 ? "#fff" : "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                <td style={{ padding: "6px 8px" }}>{item.id}</td>
                <td style={{ padding: "6px 8px", fontWeight: 700 }}>{item.tipo || "—"}</td>
                <td style={{ padding: "6px 8px" }}>{item.descricao}</td>
                <td style={{ padding: "6px 8px", textAlign: "center" }}>{item.qtd}</td>
                <td style={{ padding: "6px 8px", textAlign: "center" }}>{item.L}</td>
                <td style={{ padding: "6px 8px", textAlign: "center" }}>{item.H}</td>
                <td style={{ padding: "6px 8px" }}>{item.localizacao || "—"}</td>
                <td style={{ padding: "6px 8px" }}><span style={{ color: etapaAtual === "—" ? "#94a3b8" : ETAPA_COLORS[etapaAtual], fontWeight: 700 }}>{etapaAtual}</span></td>
                <td style={{ padding: "6px 8px", textAlign: "center", fontWeight: 700 }}>{pct}%</td>
                <td style={{ padding: "6px 8px", color: "#64748b" }}>{item.obs || "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* Com os valores ocultos a nota sai sem o total, em vez de imprimir a máscara. */}
      {visivel && (
        <div style={{ marginTop: 20, display: "flex", justifyContent: "flex-end" }}>
          <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 8, padding: "8px 18px", fontWeight: 700, color: "#1a1a1a", fontSize: 14 }}>
            Valor Total: R$ {fmt(obra.valorTotal)}
          </div>
        </div>
      )}
      <div style={{ marginTop: 40, display: "flex", gap: 60 }}>
        <div style={{ flex: 1, borderTop: "2px solid #1a1a1a", paddingTop: 6, textAlign: "center", fontSize: 12, color: "#64748b" }}>Encarregado / Responsável</div>
        <div style={{ flex: 1, borderTop: "2px solid #1a1a1a", paddingTop: 6, textAlign: "center", fontSize: 12, color: "#64748b" }}>Centauro Esquadrias</div>
      </div>
      <div style={{ marginTop: 28, display: "flex", gap: 10 }}>
        <button onClick={onBack} style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 8, padding: "9px 18px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
          Voltar
        </button>
        <button onClick={() => window.print()} style={{ background: "#10b981", color: "#fff", border: "none", borderRadius: 8, padding: "9px 18px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
          Imprimir
        </button>
      </div>
    </div>
  );
}

// ─── EQUIPES VIEW ─────────────────────────────────────────────────────────────
function EquipesView({ equipes, onSalvar, onArquivar, onReativar, onExcluir, obras, agenda }) {
  const [nome, setNome] = useState("");
  const [integrantes, setIntegrantes] = useState([]);
  const [novoInt, setNovoInt] = useState("");
  const [editingId, setEditingId] = useState(null);

  function addIntegrante() {
    const n = novoInt.trim();
    if (!n) return;
    setIntegrantes(prev => [...prev, n]);
    setNovoInt("");
  }
  function resetForm() {
    setNome(""); setIntegrantes([]); setNovoInt(""); setEditingId(null);
  }
  function salvar() {
    if (!nome.trim()) return;
    if (editingId) {
      const atual = equipes.find(e => e.id === editingId);
      onSalvar({ ...atual, nome: nome.trim(), integrantes });
    } else {
      const cor = EQUIPE_CORES[equipes.length % EQUIPE_CORES.length];
      onSalvar({ id: "eq_" + Date.now(), nome: nome.trim(), integrantes, cor });
    }
    resetForm();
  }
  function editar(eq) {
    setEditingId(eq.id); setNome(eq.nome); setIntegrantes([...eq.integrantes]); setNovoInt("");
  }
  // Arquivar, não excluir: apagar a linha faria os serviços já lançados no calendário perderem
  // a equipe e caírem em "Sem equipe". Arquivada, ela some das escolhas e fica no histórico.
  function arquivar(eq) {
    const n = usoCount(eq.id);
    const aviso = n > 0
      ? `Arquivar a equipe "${eq.nome}"?\n\nEla sai das ${n} obra(s) onde é líder e não poderá mais ser escolhida, mas continua aparecendo nos dias do calendário em que já tem serviço.`
      : `Arquivar a equipe "${eq.nome}"?\n\nEla não poderá mais ser escolhida, mas continua aparecendo nos dias do calendário em que já tem serviço.`;
    if (!confirm(aviso)) return;
    onArquivar(eq.id);
    if (editingId === eq.id) resetForm();
  }
  // count obras using each team
  const usoCount = (id) => obras.filter(o => (o.equipes || []).includes(id)).length;
  const ativas = equipes.filter(e => !e.arquivada);
  const arquivadas = equipes.filter(e => e.arquivada);
  // Quantos serviços a equipe tem na agenda. Só quem não tem nenhum (nem obra) pode ser apagada
  // de vez — apagar quem tem histórico é justamente o que o arquivamento veio evitar.
  const servicosCount = (id) => (agenda || []).filter(a => a.equipeId === id).length;
  const podeExcluir = (eq) => servicosCount(eq.id) === 0 && usoCount(eq.id) === 0;
  function excluirDeVez(eq) {
    if (!confirm(`Excluir a equipe "${eq.nome}" de vez?

Ela não tem nenhum serviço no calendário nem obra atribuída, então nada de histórico se perde. Não dá para desfazer.`)) return;
    onExcluir(eq.id);
  }

  return (
    <div style={{ padding: "24px 28px", maxWidth: 900, margin: "0 auto" }}>
      <h2 style={{ fontSize: 20, fontWeight: 800, color: "#1a1a1a", marginBottom: 4 }}>Cadastro de Equipes</h2>
      <p style={{ fontSize: 13, color: "#64748b", marginBottom: 20 }}>
        Cadastre as equipes com seus integrantes. Depois, dentro de cada obra, escolha qual(is) equipe(s) cuidará(ão) dela.
      </p>

      {/* Form */}
      <div data-caixa-alta style={{ background: "#fff", borderRadius: 12, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.07)", border: "1px solid #e2e8f0", marginBottom: 24 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", marginBottom: 12 }}>
          {editingId ? "Editar Equipe" : "Nova Equipe"}
        </div>
        <div style={{ marginBottom: 14 }}>
          <label style={{ fontSize: 12, color: "#64748b", display: "block", marginBottom: 4 }}>Nome da equipe</label>
          <input type="text" placeholder="Ex: Equipe 01" value={nome} onChange={e => setNome(e.target.value)}
            style={{ width: "100%", maxWidth: 340, border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 12px", fontSize: 14, boxSizing: "border-box" }} />
        </div>
        <div style={{ marginBottom: 14 }}>
          <label style={{ fontSize: 12, color: "#64748b", display: "block", marginBottom: 4 }}>Integrantes</label>
          <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
            <input type="text" placeholder="Nome do integrante" value={novoInt}
              onChange={e => setNovoInt(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addIntegrante(); } }}
              style={{ flex: 1, minWidth: 220, border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 12px", fontSize: 14, boxSizing: "border-box" }} />
            <button onClick={addIntegrante}
              style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 8, padding: "8px 16px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>+ Adicionar</button>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {integrantes.map((int, i) => (
              <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#eff6ff", color: "#1a1a1a", borderRadius: 999, padding: "4px 6px 4px 12px", fontSize: 13, fontWeight: 600 }}>
                {int}
                <button onClick={() => setIntegrantes(prev => prev.filter((_, idx) => idx !== i))}
                  style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: "50%", width: 18, height: 18, fontSize: 12, lineHeight: "16px", cursor: "pointer" }}>×</button>
              </span>
            ))}
            {integrantes.length === 0 && <span style={{ fontSize: 12, color: "#94a3b8", fontStyle: "italic" }}>Nenhum integrante adicionado</span>}
          </div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={salvar} disabled={!nome.trim()}
            style={{ background: nome.trim() ? "#10b981" : "#cbd5e1", color: "#fff", border: "none", borderRadius: 8, padding: "9px 20px", fontWeight: 700, fontSize: 13, cursor: nome.trim() ? "pointer" : "not-allowed" }}>
            {editingId ? "Salvar Alterações" : "Cadastrar Equipe"}
          </button>
          {editingId && (
            <button onClick={resetForm}
              style={{ background: "transparent", color: "#64748b", border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 20px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>Cancelar</button>
          )}
        </div>
      </div>

      {/* List */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {ativas.length === 0 && (
          <div style={{ textAlign: "center", padding: 40, color: "#94a3b8", fontSize: 14 }}>Nenhuma equipe cadastrada ainda</div>
        )}
        {ativas.map(eq => (
          <div key={eq.id} style={{ background: "#fff", borderRadius: 12, padding: "16px 20px", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", border: "1px solid #e2e8f0", borderLeft: `5px solid ${eq.cor}`, display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontWeight: 800, fontSize: 15, color: eq.cor }}>{eq.nome}</div>
              <div style={{ fontSize: 13, color: "#64748b", marginTop: 2 }}>
                {eq.integrantes.length > 0 ? eq.integrantes.join(" + ") : <span style={{ fontStyle: "italic", color: "#94a3b8" }}>sem integrantes</span>}
              </div>
              <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
                {usoCount(eq.id)} obra(s) atribuída(s)
              </div>
            </div>
            <button onClick={() => editar(eq)}
              style={{ background: "#eff6ff", color: "#1a1a1a", border: "none", borderRadius: 8, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Editar</button>
            <button onClick={() => arquivar(eq)} title="Sai das escolhas, mas continua no histórico do calendário"
              style={{ background: "#fef3c7", color: "#92400e", border: "none", borderRadius: 8, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Arquivar</button>
          </div>
        ))}
      </div>

      {/* Arquivadas: fora das escolhas, mas ainda no histórico do calendário e nas O.S. antigas */}
      {arquivadas.length > 0 && (
        <div style={{ marginTop: 28 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", marginBottom: 4 }}>
            Equipes arquivadas
          </div>
          <p style={{ fontSize: 12, color: "#64748b", marginTop: 0, marginBottom: 12 }}>
            Não aparecem para escolher em obra nem para receber serviço novo. Continuam nos dias do
            calendário em que já tinham serviço, e nas Ordens de Serviço daqueles dias.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {arquivadas.map(eq => (
              <div key={eq.id} style={{ background: "#f8fafc", borderRadius: 12, padding: "12px 18px", border: "1px solid #e2e8f0", borderLeft: `5px solid ${eq.cor}`, display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ fontWeight: 800, fontSize: 14, color: "#64748b" }}>{eq.nome}</div>
                  <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>
                    {eq.integrantes.length > 0 ? eq.integrantes.join(" + ") : "sem integrantes"}
                  </div>
                </div>
                <span style={{ fontSize: 11, color: "#94a3b8" }}>
                  {servicosCount(eq.id)} serviço(s) no calendário
                </span>
                <button onClick={() => onReativar(eq.id)}
                  style={{ background: "#dcfce7", color: "#166534", border: "none", borderRadius: 8, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Reativar</button>
                {podeExcluir(eq) && (
                  <button onClick={() => excluirDeVez(eq)} title="Sem serviço no calendário e sem obra: dá para apagar sem perder histórico"
                    style={{ background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: 8, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Excluir de vez</button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── CALENDAR VIEW ────────────────────────────────────────────────────────────
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const DIAS_SEMANA_LONGO = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

// ─── AGENDA DO DIA ───────────────────────────────────────────────────────────
// Um agendamento é um serviço do dia: obra (ou atividade avulsa) + equipe + período.
// Substitui a planilha "rotina trabalhos": lá cada dia é uma coluna e cada equipe um bloco com
// OBRA / ENDEREÇO / REFERÊNCIA / HORÁRIO / DESCRIÇÃO — os mesmos campos daqui.
// Além do que é lançado à mão, entram os dias das tarefas do cronograma que têm equipe
// (`planejado: true`, ver planejamento.js). O cronograma é a fonte: o calendário só ajusta o dia.
const PERIODOS = ["Dia todo", "Manhã", "Tarde", "1h", "2h", "3h", "4h"];
const PERIODO_COR = { "Dia todo": "#1a1a1a", "Manhã": "#0ea5e9", "Tarde": "#f97316" };

function idAgendamento() {
  return "ag_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
function novoAgendamento({ dia, equipeId, obra = null }) {
  return {
    id: idAgendamento(),
    dia,
    equipeId,
    obraId: obra ? obra.id : null,
    titulo: obra ? "" : "",                             // só para atividade fora das obras
    endereco: obra ? [obra.obra, obra.cidade].filter(Boolean).join(" · ") : "",
    referencia: "",
    periodo: "Dia todo",
    horaObs: "",                                        // complemento livre: "saída 5h30"
    descricao: "",
    itens: [],                                          // ids dos itens da obra que vão ser montados
    ordem: Date.now(),
  };
}
// Undefined-safe, no mesmo espírito de normObra: registro antigo continua abrindo.
function normAgendamento(a) {
  return {
    ...a,
    obraId: a.obraId || null,
    titulo: a.titulo || "",
    endereco: a.endereco || "",
    referencia: a.referencia || "",
    periodo: PERIODOS.includes(a.periodo) ? a.periodo : "Dia todo",
    horaObs: a.horaObs || "",
    descricao: a.descricao || "",
    itens: (Array.isArray(a.itens) ? a.itens : []).map(Number).filter(Number.isFinite),
    ordem: Number.isFinite(a.ordem) ? a.ordem : 0,
  };
}
// Nome curto do serviço: a obra, ou o título da atividade avulsa.
function tituloAgendamento(ag, obras) {
  if (!ag.obraId) return ag.titulo || "Atividade avulsa";
  const o = obras.find(x => x.id === ag.obraId);
  return o ? `#${o.numero} ${o.cliente}` : "(obra removida)";
}
// Os itens escolhidos para o serviço, resolvidos contra a obra. Item que sumiu da obra
// (reimportação do PDF, por exemplo) simplesmente não aparece — o id fica guardado à toa.
function itensDoAgendamento(ag, obras) {
  if (!ag.obraId || !(ag.itens || []).length) return [];
  const obra = obras.find(o => o.id === ag.obraId);
  if (!obra) return [];
  return (obra.itens || []).filter(i => ag.itens.includes(i.id));
}
// "#3 JANELA 4F · 2un · 1500×1200 · SALA"
// Muito item vem do PDF com a descrição começando em "Observações:" — na folha impressa isso é
// ruído, o que interessa é o nome da peça.
function descricaoLimpa(i) {
  return (i.descricao || "").replace(/^\s*(observa[çc][õo]es|obs)\s*:\s*/i, "").trim();
}
function descreveItem(i) {
  const nome = [i.tipo, descricaoLimpa(i)].filter(Boolean).join("  ") || "Item";
  const medida = (i.L && i.H) ? `${i.L}×${i.H}` : "";
  const extras = [i.qtd ? `${i.qtd}un` : "", medida, i.localizacao || ""].filter(Boolean);
  return `#${i.id} ${nome}` + (extras.length ? " · " + extras.join(" · ") : "");
}
// Já instalado? Serve só para avisar no popup, não bloqueia a escolha.
function itemInstalado(i) {
  return !!((i.etapas || {})["Instalação"] || {}).feito;
}

// Popup de escolha dos itens que a equipe vai montar naquele dia.
function ModalItensObra({ obra, agendamento, onConfirmar, onFechar }) {
  const [sel, setSel] = useState(() => new Set(agendamento.itens || []));
  const itens = obra ? (obra.itens || []) : [];
  const toggle = (id) => setSel(prev => {
    const n = new Set(prev);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });
  const th = { padding: "5px 6px", fontSize: 10, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase", textAlign: "left", borderBottom: "1px solid #e2e8f0" };
  const td = { padding: "5px 6px", fontSize: 12, borderBottom: "1px solid #f1f5f9", verticalAlign: "middle" };
  const btn = { borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer", border: "1px solid #e2e8f0", background: "#fff", color: "#1a1a1a" };

  return (
    <Modal open title={`Itens de #${obra.numero} ${obra.cliente}`} onClose={onFechar} width={700}>
      <div style={{ fontSize: 12, color: "#64748b", marginBottom: 10 }}>
        Marque o que vai ser montado neste dia. Vai sair na Ordem de Serviço.
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <button onClick={() => setSel(new Set(itens.map(i => i.id)))} style={btn}>Marcar todos</button>
        <button onClick={() => setSel(new Set())} style={btn}>Limpar</button>
        <span style={{ marginLeft: "auto", alignSelf: "center", fontSize: 12, fontWeight: 700, color: "#1a1a1a" }}>
          {sel.size} de {itens.length} marcado(s)
        </span>
      </div>
      <div style={{ maxHeight: "50vh", overflowY: "auto", border: "1px solid #e2e8f0", borderRadius: 8 }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ ...th, width: 30 }} />
              <th style={th}>Item</th>
              <th style={th}>Descrição</th>
              <th style={{ ...th, textAlign: "center" }}>Qtd</th>
              <th style={{ ...th, textAlign: "center" }}>Medida</th>
              <th style={th}>Local</th>
              <th style={{ ...th, textAlign: "center" }}>Feito</th>
            </tr>
          </thead>
          <tbody>
            {itens.map(i => {
              const on = sel.has(i.id);
              return (
                <tr key={i.id} onClick={() => toggle(i.id)}
                  style={{ background: on ? "#eff6ff" : "#fff", cursor: "pointer" }}>
                  <td style={{ ...td, textAlign: "center" }}>
                    <input type="checkbox" checked={on} onChange={() => toggle(i.id)}
                      onClick={e => e.stopPropagation()} style={{ cursor: "pointer" }} />
                  </td>
                  <td style={{ ...td, fontWeight: 700, whiteSpace: "nowrap" }}>
                    #{i.id} {i.tipo || ""}
                  </td>
                  <td style={{ ...td, color: "#475569" }}>{descricaoLimpa(i).slice(0, 60) || "—"}</td>
                  <td style={{ ...td, textAlign: "center" }}>{i.qtd || "—"}</td>
                  <td style={{ ...td, textAlign: "center", whiteSpace: "nowrap" }}>{(i.L && i.H) ? `${i.L}×${i.H}` : "—"}</td>
                  <td style={{ ...td, color: "#64748b" }}>{i.localizacao || "—"}</td>
                  <td style={{ ...td, textAlign: "center", whiteSpace: "nowrap" }}>
                    <span style={{ fontWeight: 700, color: itemInstalado(i) ? "#10b981" : "#94a3b8" }}>
                      {itemPercentual(i)}%
                    </span>
                    {itemInstalado(i) && <span title="Instalação já concluída" style={{ marginLeft: 4 }}>✓</span>}
                  </td>
                </tr>
              );
            })}
            {itens.length === 0 && (
              <tr><td colSpan={7} style={{ ...td, textAlign: "center", color: "#94a3b8", padding: 20 }}>Esta obra não tem itens importados.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14, flexWrap: "wrap" }}>
        <button onClick={onFechar} style={btn}>Cancelar</button>
        <button onClick={() => onConfirmar([...sel].sort((a, b) => a - b))}
          style={{ ...btn, background: "#10b981", color: "#fff", border: "none" }}>Confirmar</button>
      </div>
    </Modal>
  );
}

// Dia da semana de "YYYY-MM-DD" sem cair na armadilha de fuso do new Date(string), que é UTC.
function dowDe(dStr) {
  const [y, m, d] = dStr.split("-");
  return new Date(+y, +m - 1, +d).getDay();
}
// Dias úteis (seg-sex) de `de` até `ate`, inclusive
function diasUteisEntre(de, ate) {
  const out = [];
  let cur = de;
  let guard = 0;
  while (cur <= ate && guard < 400) {
    const dow = dowDe(cur);
    if (dow !== 0 && dow !== 6) out.push(cur);
    cur = addDays(cur, 1);
    guard++;
  }
  return out;
}

// Um serviço já agendado. Campos iguais aos da planilha, mais o botão de repetir nos próximos dias.
function CardAgendamento({ ag, obras, cor, onChange, onPedirRemocao, onRepetir, onAbrirObra, onArrastar, onEscolherItens }) {
  const [ate, setAte] = useState("");
  const obra = ag.obraId ? obras.find(o => o.id === ag.obraId) : null;
  const itensEscolhidos = itensDoAgendamento(ag, obras);
  const inp = { border: "1px solid #e2e8f0", borderRadius: 6, padding: "4px 8px", fontSize: 12, color: "#1e293b", width: "100%", boxSizing: "border-box" };
  return (
    <div draggable
      onDragStart={e => { onArrastar(); if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", ag.id); } }}
      style={{ background: ag.planejado ? "#f8fafc" : "#fff", border: "1px " + (ag.planejado ? "dashed " : "solid ") + cor + (ag.planejado ? "" : "44"), borderLeft: "4px " + (ag.planejado ? "dashed " : "solid ") + cor, borderRadius: 8, padding: "8px 10px", display: "flex", flexDirection: "column", gap: 6 }}>
      {ag.origem && (
        <div title={ag.planejado ? "Vem do cronograma da obra. Mudar algo aqui ajusta só este dia; as datas se mudam no cronograma." : "Dia do cronograma ajustado aqui no calendário"}
          style={{ fontSize: 10, fontWeight: 800, color: ag.planejado ? "#0d9488" : "#64748b", textTransform: "uppercase", letterSpacing: 0.3 }}>
          📅 {ag.planejado ? "do cronograma" : "do cronograma · ajustado"}
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span title="Arraste para outra equipe" style={{ color: "#cbd5e1", cursor: "grab", fontSize: 14, lineHeight: 1 }}>☰</span>
        {obra ? (
          <button onClick={() => onAbrirObra(obra.id)} title="Abrir a obra"
            style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontWeight: 800, fontSize: 13, color: "#1e293b", textAlign: "left" }}>
            #{obra.numero} {obra.cliente}
          </button>
        ) : (
          <input value={ag.titulo} placeholder="Atividade (ex: manutenção, verificação)"
            onChange={e => onChange({ ...ag, titulo: e.target.value })}
            style={{ ...inp, fontWeight: 800, fontSize: 13, border: "1px dashed #c9a227", background: "#fffbeb", flex: 1 }} />
        )}
        <button onClick={() => onPedirRemocao(ag)} title="Remover do dia"
          style={{ marginLeft: "auto", background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: 6, padding: "2px 9px", fontWeight: 800, fontSize: 13, cursor: "pointer" }}>×</button>
      </div>

      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
        {PERIODOS.map(pe => {
          const on = ag.periodo === pe;
          const c = PERIODO_COR[pe] || "#64748b";
          return (
            <button key={pe} onClick={() => onChange({ ...ag, periodo: pe })}
              style={{ background: on ? c : "#fff", color: on ? "#fff" : "#64748b", border: "1px solid " + (on ? c : "#e2e8f0"), borderRadius: 999, padding: "2px 9px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>{pe}</button>
          );
        })}
        <input value={ag.horaObs} placeholder="complemento (ex: saída 5h30)"
          onChange={e => onChange({ ...ag, horaObs: e.target.value })}
          style={{ ...inp, width: 180, fontSize: 11 }} />
      </div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <input value={ag.endereco} placeholder="Endereço" onChange={e => onChange({ ...ag, endereco: e.target.value })}
          style={{ ...inp, flex: 2, minWidth: 150 }} />
        <input value={ag.referencia} placeholder="Referência" onChange={e => onChange({ ...ag, referencia: e.target.value })}
          style={{ ...inp, flex: 1, minWidth: 110 }} />
      </div>

      {obra && (
        <div style={{ display: "flex", gap: 6, alignItems: "flex-start", flexWrap: "wrap" }}>
          <button onClick={() => onEscolherItens(ag)}
            title="Escolher os itens da obra que serão montados neste dia"
            style={{ background: itensEscolhidos.length ? "#eff6ff" : "#fff", color: "#1a1a1a", border: "1px solid " + (itensEscolhidos.length ? "#bfdbfe" : "#e2e8f0"), borderRadius: 999, padding: "3px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>
            🔩 Itens ({itensEscolhidos.length})
          </button>
          <div style={{ fontSize: 11, color: itensEscolhidos.length ? "#475569" : "#94a3b8", alignSelf: "center", flex: 1, minWidth: 120 }}>
            {itensEscolhidos.length
              ? itensEscolhidos.slice(0, 3).map(i => `#${i.id} ${i.tipo || ""}`.trim()).join(" · ")
                + (itensEscolhidos.length > 3 ? ` +${itensEscolhidos.length - 3}` : "")
              : "nenhum item escolhido"}
          </div>
        </div>
      )}

      <textarea value={ag.descricao} placeholder="Descrição do serviço / anotações" rows={2}
        onChange={e => onChange({ ...ag, descricao: e.target.value })}
        style={{ ...inp, resize: "vertical", fontFamily: "inherit" }} />

      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, color: "#94a3b8" }}>Repetir até</span>
        <input type="date" value={ate} min={addDays(ag.dia, 1)} onChange={e => setAte(e.target.value)}
          style={{ ...inp, width: 140 }} />
        <button disabled={!ate || ate <= ag.dia} onClick={() => { onRepetir(ag, ate); setAte(""); }}
          title="Cria este mesmo serviço nos dias úteis até a data escolhida"
          style={{ background: (!ate || ate <= ag.dia) ? "#f1f5f9" : "#1a1a1a", color: (!ate || ate <= ag.dia) ? "#94a3b8" : "#fff", border: "none", borderRadius: 6, padding: "4px 10px", fontSize: 11, fontWeight: 700, cursor: (!ate || ate <= ag.dia) ? "default" : "pointer" }}>
          Repetir
        </button>
      </div>
    </div>
  );
}

// Tela do dia expandido: obras à esquerda, equipes à direita, arrasta e solta pra combinar.
function DiaAgenda({ dia, obras, equipes, agenda, choques = [], onSalvar, onExcluir, onVoltar, onAbrirObra, onEmitirOS }) {
  const [busca, setBusca] = useState("");
  // Ref, não estado: o navegador lê no dragstart, antes de qualquer re-render (mesma razão do
  // arrastar da lista de obras).
  const arrastando = useRef(null);          // { obraId } | { avulso } | { agId }
  const [alvo, setAlvo] = useState(null);   // equipe sob o cursor
  const [escolhendoItens, setEscolhendoItens] = useState(null);   // agendamento com o popup de itens aberto
  const [confirmarRemocao, setConfirmarRemocao] = useState(null); // agendamento aguardando confirmação

  const [y, m, d] = dia.split("-");
  const dow = DIAS_SEMANA_LONGO[dowDe(dia)];

  const agendaDoDia = agenda.filter(a => a.dia === dia);
  const ativas = obras.filter(o => o.status !== "Concluído");
  const q = busca.trim().toLowerCase();
  const listaObras = q
    ? ativas.filter(o => o.cliente.toLowerCase().includes(q) || o.numero.includes(q) || (o.obra || "").toLowerCase().includes(q) || (o.cidade || "").toLowerCase().includes(q))
    : ativas;

  const doEquipe = (eqId) => agendaDoDia.filter(a => a.equipeId === eqId).sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  const semEquipe = agendaDoDia.filter(a => !equipes.some(e => e.id === a.equipeId));
  // Equipe arquivada não recebe serviço novo, mas continua na tela do dia em que já tem um —
  // é isso que preserva o histórico de quem fez o quê.
  const equipesDoDia = equipes.filter(e => !e.arquivada || doEquipe(e.id).length > 0);

  // Último dia antes deste que tem alguma coisa marcada — é o que "copiar do dia anterior" traz.
  const diaAnterior = agenda.filter(a => a.dia < dia).map(a => a.dia).sort().pop() || null;

  function limpar() { arrastando.current = null; setAlvo(null); }

  function soltarEm(equipeId) {
    const drag = arrastando.current;
    limpar();
    if (!drag) return;
    if (drag.agId) {                                    // mover serviço já criado para outra equipe
      const ag = agendaDoDia.find(a => a.id === drag.agId);
      if (ag && ag.equipeId !== equipeId) onSalvar({ ...ag, equipeId });
      return;
    }
    const obra = drag.obraId ? obras.find(o => o.id === drag.obraId) : null;
    criar(equipeId, obra);
  }

  // Cria o serviço e, se for de obra com itens, já abre o popup para escolher o que será montado.
  function criar(equipeId, obra) {
    const ag = novoAgendamento({ dia, equipeId, obra });
    onSalvar(ag);
    if (obra && (obra.itens || []).length) setEscolhendoItens(ag);
  }

  function copiarDoDiaAnterior() {
    if (!diaAnterior) return;
    // A cópia é serviço manual: não leva a ligação com o cronograma (senão regravaria o dia de origem).
    agenda.filter(a => a.dia === diaAnterior)
      .forEach(({ planejado, origem, cancelado, ...a }, i) => onSalvar({ ...a, id: idAgendamento(), dia, ordem: Date.now() + i }));
  }

  // Repete o serviço nos dias úteis seguintes, até a data escolhida
  function repetir(ag, ate) {
    const { planejado, origem, cancelado, ...base } = ag;
    diasUteisEntre(addDays(ag.dia, 1), ate)
      .forEach((d2, i) => onSalvar({ ...base, id: idAgendamento(), dia: d2, ordem: Date.now() + i }));
  }

  return (
    <div style={{ padding: "20px 24px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 16, flexWrap: "wrap" }}>
        <button onClick={onVoltar}
          style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 8, padding: "8px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>‹ Voltar ao mês</button>
        <div>
          <div style={{ fontSize: 19, fontWeight: 800, color: "#1a1a1a" }}>{d}/{m}/{y} — {dow}</div>
          <div style={{ fontSize: 12, color: "#64748b" }}>
            {agendaDoDia.length === 0 ? "Nenhum serviço definido" : agendaDoDia.length + " serviço(s) distribuído(s)"}
          </div>
        </div>
        {diaAnterior && (
          <button onClick={copiarDoDiaAnterior} title={"Traz tudo que estava marcado em " + fmtDate(diaAnterior)}
            style={{ marginLeft: "auto", background: "#fffbeb", color: "#92400e", border: "1px solid #fde68a", borderRadius: 8, padding: "8px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>
            ⧉ Copiar do dia anterior ({fmtDate(diaAnterior)})
          </button>
        )}
        <button onClick={() => onEmitirOS(dia, dia)} disabled={agendaDoDia.length === 0}
          title={agendaDoDia.length === 0 ? "Distribua os serviços do dia primeiro" : "Imprime a O.S. deste dia, uma folha por equipe"}
          style={{ marginLeft: diaAnterior ? 0 : "auto", background: agendaDoDia.length ? "#c9a227" : "#e2e8f0", color: agendaDoDia.length ? "#fff" : "#94a3b8", border: "none", borderRadius: 8, padding: "8px 14px", fontWeight: 700, fontSize: 12, cursor: agendaDoDia.length ? "pointer" : "not-allowed" }}>
          🖨️ Emitir O.S. do dia
        </button>
      </div>

      <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
        {/* ── Esquerda: obras + atividade avulsa ── */}
        <div style={{ width: 290, flexShrink: 0, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 11, color: "#94a3b8", fontWeight: 700, textTransform: "uppercase", marginBottom: 8 }}>Arraste para uma equipe →</div>

          <div draggable
            onDragStart={e => { arrastando.current = { avulso: true }; if (e.dataTransfer) e.dataTransfer.setData("text/plain", "avulso"); }}
            onDragEnd={limpar}
            style={{ background: "#fffbeb", border: "1px dashed #c9a227", color: "#92400e", borderRadius: 8, padding: "8px 10px", fontSize: 12, fontWeight: 800, cursor: "grab", marginBottom: 10 }}>
            🔧 Atividade avulsa <span style={{ fontWeight: 500 }}>(fora das obras)</span>
          </div>

          <input type="search" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar obra..."
            style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 8, padding: "7px 10px", fontSize: 12, boxSizing: "border-box", marginBottom: 8 }} />

          <div style={{ display: "flex", flexDirection: "column", gap: 5, maxHeight: 520, overflowY: "auto" }}>
            {listaObras.map(o => (
              <div key={o.id} draggable
                onDragStart={e => { arrastando.current = { obraId: o.id }; if (e.dataTransfer) { e.dataTransfer.effectAllowed = "copy"; e.dataTransfer.setData("text/plain", o.id); } }}
                onDragEnd={limpar}
                title={(o.obra || "") + " " + (o.cidade || "")}
                style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "6px 9px", cursor: "grab" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#1e293b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>#{o.numero} {o.cliente}</div>
                <div style={{ fontSize: 10, color: "#94a3b8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.cidade || "—"}</div>
              </div>
            ))}
            {listaObras.length === 0 && <div style={{ fontSize: 12, color: "#94a3b8", padding: 8 }}>Nenhuma obra encontrada</div>}
          </div>
        </div>

        {/* ── Direita: uma faixa por equipe (área de soltura) ── */}
        <div style={{ flex: 1, minWidth: 320, display: "flex", flexDirection: "column", gap: 12 }}>
          {equipes.length === 0 && (
            <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "14px 18px", fontSize: 13, color: "#92400e" }}>
              Cadastre as equipes em <b>Equipes</b> para distribuir os serviços do dia.
            </div>
          )}
          {equipesDoDia.map(eq => {
            const lista = doEquipe(eq.id);
            const sobre = alvo === eq.id;
            const arq = !!eq.arquivada;
            return (
              <div key={eq.id}
                onDragOver={e => { if (!arq) { e.preventDefault(); setAlvo(eq.id); } }}
                onDragLeave={() => setAlvo(a => a === eq.id ? null : a)}
                onDrop={e => { if (arq) return; e.preventDefault(); soltarEm(eq.id); }}
                style={{ background: sobre ? eq.cor + "10" : (arq ? "#f8fafc" : "#fff"), border: "1px " + (sobre ? "dashed " : "solid ") + (sobre ? eq.cor : "#e2e8f0"), borderRadius: 12, padding: 12, opacity: arq ? 0.85 : 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
                  <span style={{ width: 10, height: 10, borderRadius: "50%", background: eq.cor, display: "inline-block" }} />
                  <span style={{ fontWeight: 800, fontSize: 14, color: "#1e293b" }}>{eq.nome}</span>
                  {arq && (
                    <span title="Equipe arquivada — fica no histórico, mas não recebe serviço novo"
                      style={{ background: "#e2e8f0", color: "#475569", borderRadius: 999, padding: "1px 8px", fontSize: 10, fontWeight: 800, textTransform: "uppercase" }}>arquivada</span>
                  )}
                  {eq.integrantes.length > 0 && <span style={{ fontSize: 12, color: "#64748b" }}>— {eq.integrantes.join(" + ")}</span>}
                  <span style={{ fontSize: 11, color: "#94a3b8" }}>{lista.length} serviço(s)</span>
                  {(() => {
                    const ch = choques.find(c => c.dia === dia && c.equipeId === eq.id);
                    return ch ? <span title={`Esta equipe está em mais de um lugar neste dia — ${ch.motivo}`}
                      style={{ background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 999, padding: "1px 8px", fontSize: 10.5, fontWeight: 800 }}>⚠ choque de agenda</span> : null;
                  })()}
                  {!arq && (
                    <select value="" onChange={e => {
                        const v = e.target.value;
                        if (!v) return;
                        criar(eq.id, v === "__avulso" ? null : obras.find(o => o.id === v));
                        e.target.value = "";
                      }}
                      style={{ marginLeft: "auto", border: "1px dashed #c9a227", color: "#c9a227", background: "#fffbeb", borderRadius: 8, padding: "4px 8px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
                      <option value="">+ Adicionar</option>
                      <option value="__avulso">🔧 Atividade avulsa</option>
                      {ativas.map(o => <option key={o.id} value={o.id}>#{o.numero} {o.cliente}</option>)}
                    </select>
                  )}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {lista.map(ag => (
                    <CardAgendamento key={ag.id} ag={ag} obras={obras} cor={eq.cor}
                      onChange={onSalvar} onPedirRemocao={setConfirmarRemocao} onRepetir={repetir} onAbrirObra={onAbrirObra}
                      onArrastar={() => { arrastando.current = { agId: ag.id }; }}
                      onEscolherItens={setEscolhendoItens} />
                  ))}
                  {lista.length === 0 && (
                    <div style={{ fontSize: 12, color: "#94a3b8", fontStyle: "italic" }}>
                      {arq ? "Equipe arquivada — sem serviço neste dia." : "Solte uma obra aqui para dar serviço a esta equipe."}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Serviços cuja equipe foi excluída depois — não somem, ficam aqui para remanejar */}
          {semEquipe.length > 0 && (
            <div style={{ background: "#fff", border: "1px solid #fecaca", borderRadius: 12, padding: 12 }}>
              <div style={{ fontWeight: 800, fontSize: 13, color: "#dc2626", marginBottom: 8 }}>Sem equipe (equipe removida)</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {semEquipe.map(ag => (
                  <CardAgendamento key={ag.id} ag={ag} obras={obras} cor="#dc2626"
                    onChange={onSalvar} onPedirRemocao={setConfirmarRemocao} onRepetir={repetir} onAbrirObra={onAbrirObra}
                    onArrastar={() => { arrastando.current = { agId: ag.id }; }}
                    onEscolherItens={setEscolhendoItens} />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Escolha dos itens que a equipe vai montar */}
      {escolhendoItens && (() => {
        const atual = agendaDoDia.find(a => a.id === escolhendoItens.id) || escolhendoItens;
        const obra = obras.find(o => o.id === atual.obraId);
        if (!obra) return null;
        return (
          <ModalItensObra obra={obra} agendamento={atual}
            onFechar={() => setEscolhendoItens(null)}
            onConfirmar={(ids) => { onSalvar({ ...atual, itens: ids }); setEscolhendoItens(null); }} />
        );
      })()}

      {/* Remover serviço: some com a descrição e os itens, então pergunta antes */}
      <Modal open={!!confirmarRemocao} title="Remover serviço do dia" onClose={() => setConfirmarRemocao(null)} width={440}>
        {confirmarRemocao && (
          <>
            <div style={{ fontSize: 13, color: "#1e293b", fontWeight: 700, marginBottom: 4 }}>
              {tituloAgendamento(confirmarRemocao, obras)}
            </div>
            <div style={{ fontSize: 12, color: "#64748b", marginBottom: 14 }}>
              {(equipes.find(e => e.id === confirmarRemocao.equipeId) || {}).nome || "Sem equipe"}
              {" · "}{fmtDate(confirmarRemocao.dia)}{" · "}{confirmarRemocao.periodo}
              <div style={{ marginTop: 8, color: "#dc2626" }}>
                {confirmarRemocao.origem
                  ? "Este dia vem do cronograma: sai só do calendário (a tarefa continua no cronograma). Para mudar as datas de vez, ajuste o cronograma da obra."
                  : "A descrição, a referência e os itens escolhidos são apagados junto. Não dá para desfazer."}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button onClick={() => setConfirmarRemocao(null)}
                style={{ background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Cancelar</button>
              <button onClick={() => { onExcluir(confirmarRemocao.id); setConfirmarRemocao(null); }}
                style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Remover</button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

function CalendarView({ obras, equipes, agenda, choques = [], lembretes, mesSel, diaSel, onNavegar, onVoltarDia, onSalvarAgendamento, onExcluirAgendamento, onSalvarLembrete, onExcluirLembrete, onSelectObra, onEmitirOS, onRelatorio }) {
  const hoje = new Date();
  // O helper global hoje() está sombreado pelo Date acima, então monta a string a partir dele.
  const hojeISO = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
  // Mês e dia aberto vêm da view (rotas.js): voltar de uma obra aberta pelo dia cai no mesmo dia.
  const mesValido = /^\d{4}-\d{2}$/.test(mesSel || "") ? mesSel : (diaSel ? diaSel.slice(0, 7) : "");
  const ano = mesValido ? Number(mesValido.slice(0, 4)) : hoje.getFullYear();
  const mes = mesValido ? Number(mesValido.slice(5, 7)) - 1 : hoje.getMonth(); // 0-11
  const diaAberto = diaSel || null; // "YYYY-MM-DD" — dia expandido
  const chaveMes = (a, m) => `${a}-${String(m + 1).padStart(2, "0")}`;
  const irMes = (a, m) => onNavegar({ mes: chaveMes(a, m) }, "replace");
  const [emitindo, setEmitindo] = useState(false);
  const [osIni, setOsIni] = useState(hojeISO);
  const [osFim, setOsFim] = useState(hojeISO);

  function prevMes() { if (mes === 0) irMes(ano - 1, 11); else irMes(ano, mes - 1); }
  function nextMes() { if (mes === 11) irMes(ano + 1, 0); else irMes(ano, mes + 1); }

  // Build calendar grid (start on Sunday)
  const primeiroDia = new Date(ano, mes, 1);
  const offset = primeiroDia.getDay();
  const diasNoMes = new Date(ano, mes + 1, 0).getDate();
  const celulas = [];
  for (let i = 0; i < offset; i++) celulas.push(null);
  for (let d = 1; d <= diasNoMes; d++) celulas.push(d);
  while (celulas.length % 7 !== 0) celulas.push(null);

  const diaStr = (dia) => `${ano}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
  // Serviços do dia: os lançados aqui e os que vêm do cronograma (tarefa com equipe).
  function agendaNoDia(dia) {
    const d = diaStr(dia);
    return agenda.filter(a => a.dia === d).sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  }
  const corEquipe = (eqId) => (equipes.find(e => e.id === eqId) || {}).cor || "#64748b";
  const nomeEquipe = (eqId) => (equipes.find(e => e.id === eqId) || {}).nome || "Sem equipe";

  const ehHoje = (dia) => dia && ano === hoje.getFullYear() && mes === hoje.getMonth() && dia === hoje.getDate();

  // Prévia do que vai sair na impressão, para não emitir às cegas.
  const previa = agruparPorEquipe(agenda, equipes, osIni, osFim);
  const totalServicos = previa.reduce((n, g) => n + g.linhas.length, 0);

  // Semana de segunda a sábado, que é como a equipe trabalha.
  function semanaDe(base) {
    const dow = dowDe(base);
    const seg = addDays(base, dow === 0 ? -6 : 1 - dow);
    return [seg, addDays(seg, 5)];
  }
  function definirPeriodo(ini, fim) { setOsIni(ini); setOsFim(fim); }

  if (diaAberto) {
    return (
      <DiaAgenda dia={diaAberto} obras={obras} equipes={equipes} agenda={agenda} choques={choques}
        onSalvar={onSalvarAgendamento} onExcluir={onExcluirAgendamento}
        onVoltar={onVoltarDia} onAbrirObra={onSelectObra}
        onEmitirOS={onEmitirOS} />
    );
  }

  return (
    // Duas colunas: o mês ocupa o que sobrar e o mural de lembretes fica fixo à direita.
    // flexWrap faz o painel cair abaixo do mês em tela estreita, como no DiaAgenda.
    <div style={{ padding: "24px 28px", maxWidth: 1560, margin: "0 auto", display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
      <div style={{ flex: 1, minWidth: 620 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 20, flexWrap: "wrap" }}>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: "#1a1a1a", margin: 0 }}>Calendário de Obras</h2>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          <button onClick={prevMes} style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 8, width: 34, height: 34, fontSize: 16, cursor: "pointer" }}>‹</button>
          <div style={{ fontSize: 16, fontWeight: 800, color: "#1a1a1a", minWidth: 170, textAlign: "center" }}>{MESES[mes]} {ano}</div>
          <button onClick={nextMes} style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 8, width: 34, height: 34, fontSize: 16, cursor: "pointer" }}>›</button>
          <button onClick={() => irMes(hoje.getFullYear(), hoje.getMonth())}
            style={{ background: "#c9a227", color: "#fff", border: "none", borderRadius: 8, padding: "0 14px", height: 34, fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Hoje</button>
          <button onClick={() => { definirPeriodo(hojeISO, hojeISO); setEmitindo(true); }}
            title="Imprime a O.S. de um dia, de uma semana ou do período que você escolher"
            style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 8, padding: "0 14px", height: 34, fontWeight: 700, fontSize: 12, cursor: "pointer" }}>🖨️ Emitir O.S.</button>
          {onRelatorio && (
            <button onClick={() => onRelatorio(`${chaveMes(ano, mes)}-01`, `${chaveMes(ano, mes)}-${String(diasNoMes).padStart(2, "0")}`)}
              title="Relatório com gráficos dos serviços deste mês: por dia, por equipe e por obra"
              style={{ background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 8, padding: "0 14px", height: 34, fontWeight: 700, fontSize: 12, cursor: "pointer" }}>📈 Relatório do mês</button>
          )}
        </div>
      </div>

      <Modal open={emitindo} title="Emitir Ordem de Serviço" onClose={() => setEmitindo(false)}>
        <div style={{ fontSize: 13, color: "#475569", marginBottom: 14 }}>
          A O.S. sai da agenda: o que estiver distribuído no período vira uma folha por equipe.
        </div>

        <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
          {[
            ["Hoje", () => definirPeriodo(hojeISO, hojeISO)],
            ["Esta semana", () => definirPeriodo(...semanaDe(hojeISO))],
            ["Próxima semana", () => definirPeriodo(...semanaDe(addDays(hojeISO, 7)))],
          ].map(([rotulo, aplicar]) => (
            <button key={rotulo} onClick={aplicar}
              style={{ background: "#f1f5f9", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 7, padding: "6px 12px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>{rotulo}</button>
          ))}
        </div>

        <div style={{ display: "flex", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 4 }}>De</div>
            <input type="date" value={osIni} onChange={e => setOsIni(e.target.value)}
              style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "7px 10px", fontSize: 13 }} />
          </div>
          <div>
            <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 4 }}>Até</div>
            <input type="date" value={osFim} min={osIni} onChange={e => setOsFim(e.target.value)}
              style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "7px 10px", fontSize: 13 }} />
          </div>
        </div>

        <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", marginBottom: 18 }}>
          {totalServicos === 0 ? (
            <div style={{ fontSize: 12.5, color: "#94a3b8" }}>Nenhum serviço agendado neste período.</div>
          ) : (
            <>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: "#1a1a1a", marginBottom: 6 }}>
                {previa.length} folha(s) · {totalServicos} serviço(s)
              </div>
              {previa.map(g => (
                <div key={g.equipe ? g.equipe.id : "sem"} style={{ fontSize: 12, color: g.equipe ? "#475569" : "#dc2626", display: "flex", gap: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, marginTop: 4, flexShrink: 0, background: g.equipe ? g.equipe.cor : "#dc2626" }} />
                  {g.equipe ? g.equipe.nome : "Sem equipe (equipe excluída)"} — {g.linhas.length} serviço(s)
                </div>
              ))}
            </>
          )}
        </div>

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button onClick={() => setEmitindo(false)}
            style={{ background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Cancelar</button>
          <button onClick={() => { setEmitindo(false); onEmitirOS(osIni, osFim); }} disabled={totalServicos === 0 || osFim < osIni}
            style={{ background: totalServicos && osFim >= osIni ? "#c9a227" : "#e2e8f0", color: totalServicos && osFim >= osIni ? "#fff" : "#94a3b8", border: "none", borderRadius: 7, padding: "7px 16px", fontWeight: 700, fontSize: 12, cursor: totalServicos && osFim >= osIni ? "pointer" : "not-allowed" }}>
            Emitir
          </button>
        </div>
      </Modal>

      <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: "10px 16px", fontSize: 12, color: "#64748b", marginBottom: 16 }}>
        Clique num dia para distribuir os serviços: arraste a obra para a equipe, defina o período e escreva a descrição.
        Os dias das tarefas do cronograma que têm equipe já aparecem aqui (tracejados).
      </div>

      {/* Weekday header */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6, marginBottom: 6 }}>
        {DIAS_SEMANA.map(d => (
          <div key={d} style={{ textAlign: "center", fontSize: 12, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase" }}>{d}</div>
        ))}
      </div>
      {/* Day cells */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6 }}>
        {celulas.map((dia, i) => {
          const lista = dia ? agendaNoDia(dia) : [];
          const choqueDia = dia ? choques.filter(c => c.dia === diaStr(dia)) : [];
          return (
            <div key={i}
              onClick={() => dia && onNavegar({ mes: chaveMes(ano, mes), dia: diaStr(dia) }, "push")}
              title={dia ? "Clique para definir os serviços do dia" : undefined}
              style={{ minHeight: 110, minWidth: 0, background: dia ? "#fff" : "transparent", borderRadius: 8, border: dia ? "1px solid #e2e8f0" : "none", padding: dia ? 6 : 0, boxShadow: ehHoje(dia) ? "0 0 0 2px #c9a227" : "none", cursor: dia ? "pointer" : "default" }}>
              {dia && (
                <>
                  <div style={{ fontSize: 12, fontWeight: 700, color: ehHoje(dia) ? "#c9a227" : "#64748b", marginBottom: 4, display: "flex", justifyContent: "flex-end", gap: 4 }}>
                    {choqueDia.length > 0 && (
                      <span title={choqueDia.map(c => `${nomeEquipe(c.equipeId)}: ${c.motivo}`).join("\n")}
                        style={{ color: "#dc2626", fontSize: 11 }}>⚠</span>
                    )}
                    {dia}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    {lista.slice(0, 4).map(ag => (
                      <div key={ag.id}
                        onClick={e => { if (ag.obraId) { e.stopPropagation(); onSelectObra(ag.obraId); } }}
                        title={`${nomeEquipe(ag.equipeId)} — ${tituloAgendamento(ag, obras)} · ${ag.periodo}${ag.descricao ? " · " + ag.descricao : ""}`}
                        style={ag.planejado
                          ? { background: "#fff", color: corEquipe(ag.equipeId), border: `1px dashed ${corEquipe(ag.equipeId)}`, borderRadius: 4, padding: "1px 5px", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }
                          : { background: corEquipe(ag.equipeId), color: "#fff", borderRadius: 4, padding: "2px 6px", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {tituloAgendamento(ag, obras)}
                      </div>
                    ))}
                    {lista.length > 4 && <div style={{ fontSize: 10, color: "#94a3b8", fontWeight: 700 }}>+{lista.length - 4} mais</div>}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      </div>

      <PainelLembretes lembretes={lembretes} obras={obras}
        onSalvar={onSalvarLembrete} onExcluir={onExcluirLembrete} onSelectObra={onSelectObra} />
    </div>
  );
}

// ─── CARDS DA LISTA DE OBRAS ─────────────────────────────────────────────────

// A alça é a única parte que "arma" o arrasto: o navegador decide no mousedown, antes do render.
function AlcaArrasto({ onArmar, onDesarmar }) {
  return (
    <div title="Arraste para reordenar"
      onMouseDown={onArmar}
      onMouseUp={onDesarmar}
      onClick={e => e.stopPropagation()}
      style={{ alignSelf: "center", color: "#94a3b8", fontSize: 20, lineHeight: 1, cursor: "grab", padding: "0 4px", userSelect: "none" }}
    >☰</div>
  );
}

// Botão discreto que abre o modal de agrupamento.
function BotaoGrupo({ n, onClick }) {
  return (
    <button
      title={n > 1 ? `${n} contratos nesta obra — clique para separar ou juntar` : "Juntar esta obra a outra"}
      onClick={e => { e.stopPropagation(); onClick(); }}
      style={{
        background: n > 1 ? "#eff6ff" : "transparent", color: n > 1 ? "#1d4ed8" : "#cbd5e1",
        border: "1px solid " + (n > 1 ? "#bfdbfe" : "#e2e8f0"), borderRadius: 999,
        padding: n > 1 ? "2px 10px" : "2px 7px", fontSize: 11, fontWeight: 800, cursor: "pointer", lineHeight: 1.6,
      }}>
      ⛓{n > 1 ? ` ${n} contratos` : ""}
    </button>
  );
}

const cardBase = (isOver, isDragging) => ({
  background: "#fff", borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.07)",
  border: "1px solid #e2e8f0", borderTop: isOver ? "3px solid #1a1a1a" : "1px solid #e2e8f0",
  transition: "box-shadow 0.15s", opacity: isDragging ? 0.4 : 1,
});
const realce = {
  entra: e => e.currentTarget.style.boxShadow = "0 4px 16px rgba(0,0,0,0.12)",
  sai: e => e.currentTarget.style.boxShadow = "0 1px 4px rgba(0,0,0,0.07)",
};

// Badges 👷 das equipes da obra.
function EquipesDaObra({ ids, equipes }) {
  if (!(ids || []).length) return null;
  return (
    <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
      {ids.map(id => {
        const eq = equipes.find(e => e.id === id);
        if (!eq) return null;
        return (
          <span key={id} style={{ background: eq.cor + "1a", color: eq.cor, border: `1px solid ${eq.cor}55`, borderRadius: 999, padding: "2px 10px", fontSize: 11, fontWeight: 700 }}>
            👷 {eq.nome}
          </span>
        );
      })}
    </div>
  );
}

// Obra com um contrato só — o card de sempre, sem mudança visual.
function CardObra({ os, equipes, onSelect, onStatusChange, onFlagsChange, onAbrirGrupo, alca, dragProps, isDragging, isOver, capaUrl }) {
  const { cfg } = useConfig();
  const pct = os.itens.length > 0
    ? Math.round(os.itens.reduce((a, i) => a + itemPercentual(i), 0) / os.itens.length)
    : 0;
  const statusColor = STATUS_COLORS[os.status] || "#94a3b8";
  const fin = finObra(os);
  const dias = diasDesdeContrato(os);
  return (
    <div {...dragProps}
      style={{ ...cardBase(isOver, isDragging), padding: "18px 22px", cursor: "pointer" }}
      onClick={() => onSelect(os.id)}
      onMouseEnter={realce.entra} onMouseLeave={realce.sai}
    >
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
        {alca}
        <div style={{ background: "#1a1a1a", color: "#fff", borderRadius: 8, padding: "6px 14px", fontWeight: 800, fontSize: 18, minWidth: 60, textAlign: "center" }}>
          #{os.numero}
        </div>
        {capaUrl && <img src={capaUrl} alt="" style={{ width: cfg.capaLista, height: Math.round(cfg.capaLista * 3 / 4), objectFit: "cover", borderRadius: 8, border: "1px solid #e2e8f0", flexShrink: 0 }} />}
        {precisaAlertaCompras(os) && (
          <span title="Falta comprar mais do que ainda vai receber dessa obra" style={{ alignSelf: "center", fontSize: 20, lineHeight: 1 }}>🚩</span>
        )}
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontWeight: 700, fontSize: 15, color: "#1e293b" }}>{os.cliente}</div>
            <BotaoGrupo n={1} onClick={onAbrirGrupo} />
          </div>
          <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{os.obra || "—"} · {os.cidade}</div>
          <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
            Vendedor: {os.vendedor} · Início: {os.dataInicio ? fmtDate(os.dataInicio) : "a definir"}
          </div>
          <EquipesDaObra ids={os.equipes} equipes={equipes} />
        </div>
        {/* Informativo: o que ainda entra e o que ainda sai desta obra + contrato + bandeiras */}
        <div style={{ minWidth: 230, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 10, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase" }}>● A Receber</div>
              <div style={{ fontSize: 15, fontWeight: 800, color: "#f59e0b" }}><Dinheiro v={fin.aReceber} /></div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: "#dc2626", fontWeight: 700, textTransform: "uppercase" }}>● A Pagar</div>
              <div style={{ fontSize: 15, fontWeight: 800, color: "#dc2626" }}><Dinheiro v={fin.aPagar} /></div>
            </div>
          </div>
          <div style={{ fontSize: 11, color: "#94a3b8", display: "flex", gap: 8, flexWrap: "wrap" }}>
            <span>Contrato: {os.dataContrato ? fmtDate(os.dataContrato) : "a definir"}</span>
            {dias !== null && (
              <span title="Dias corridos desde a data do contrato" style={{ color: corDias(dias), fontWeight: 800 }}>
                ⏱ {dias} dia{dias === 1 ? "" : "s"}
              </span>
            )}
          </div>
          <FlagsObra flags={os.flags} onChange={fs => onFlagsChange(os.id, fs)} size={12} />
        </div>
        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>Itens</div>
            <div style={{ fontWeight: 800, fontSize: 18 }}>{os.itens.length}</div>
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>Peças</div>
            <div style={{ fontWeight: 800, fontSize: 18 }}>{os.itens.reduce((a, i) => a + (i.qtd || 0), 0)}</div>
          </div>
          <div style={{ minWidth: 120 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
              <span style={{ fontSize: 11, color: "#94a3b8" }}>Progresso</span>
              <span style={{ fontSize: 12, fontWeight: 700 }}>{pct}%</span>
            </div>
            <ProgressBar value={pct} height={8} />
          </div>
          <div style={{ textAlign: "right" }}>
            <select
              value={os.status}
              onClick={e => e.stopPropagation()}
              onChange={e => { e.stopPropagation(); onStatusChange(os.id, e.target.value); }}
              style={{ background: statusColor + "22", color: statusColor, border: `1px solid ${statusColor}55`, borderRadius: 999, padding: "2px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
            >
              {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}

// Obra com dois ou mais contratos: cabeçalho consolidado + uma linha por contrato.
// Status e bandeiras ficam na linha do contrato, não no cabeçalho — são dele.
function CardGrupo({ g, equipes, onSelect, onStatusChange, onFlagsChange, onAbrirGrupo, alca, dragProps, isDragging, isOver, capaUrl }) {
  const { cfg } = useConfig();
  return (
    <div {...dragProps}
      style={{ ...cardBase(isOver, isDragging), borderLeft: "4px solid #1d4ed8", overflow: "hidden" }}
      onMouseEnter={realce.entra} onMouseLeave={realce.sai}
    >
      {/* Cabeçalho da obra */}
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap", padding: "16px 22px 14px" }}>
        {alca}
        {capaUrl && <img src={capaUrl} alt="" style={{ width: cfg.capaLista, height: Math.round(cfg.capaLista * 3 / 4), objectFit: "cover", borderRadius: 8, border: "1px solid #e2e8f0", flexShrink: 0 }} />}
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontWeight: 800, fontSize: 16, color: "#1e293b" }}>{g.nome}</div>
            <BotaoGrupo n={g.contratos.length} onClick={onAbrirGrupo} />
            {g.emAlerta > 0 && (
              <span title={`${g.emAlerta} contrato(s) com compras acima do que ainda vai receber`} style={{ fontSize: 17, lineHeight: 1 }}>🚩</span>
            )}
          </div>
          <div style={{ fontSize: 11.5, color: "#94a3b8", marginTop: 3 }}>
            {[...new Set(g.contratos.map(o => o.cidade).filter(Boolean))].join(" · ") || "—"}
          </div>
        </div>
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 10, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase" }}>● A Receber</div>
            <div style={{ fontSize: 15, fontWeight: 800, color: "#f59e0b" }}><Dinheiro v={g.fin.aReceber} /></div>
          </div>
          <div>
            <div style={{ fontSize: 10, color: "#dc2626", fontWeight: 700, textTransform: "uppercase" }}>● A Pagar</div>
            <div style={{ fontSize: 15, fontWeight: 800, color: "#dc2626" }}><Dinheiro v={g.fin.aPagar} /></div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>Itens</div>
            <div style={{ fontWeight: 800, fontSize: 18 }}>{g.itens}</div>
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>Peças</div>
            <div style={{ fontWeight: 800, fontSize: 18 }}>{g.pecas}</div>
          </div>
          <div style={{ minWidth: 120 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
              <span style={{ fontSize: 11, color: "#94a3b8" }}>Progresso</span>
              <span style={{ fontSize: 12, fontWeight: 700 }}>{g.pct}%</span>
            </div>
            <ProgressBar value={g.pct} height={8} />
          </div>
        </div>
      </div>

      {/* Uma linha por contrato */}
      <div style={{ background: "#f8fafc", borderTop: "1px solid #e2e8f0" }}>
        {g.contratos.map(os => (
          <LinhaContrato key={os.id} os={os} equipes={equipes}
            onSelect={onSelect} onStatusChange={onStatusChange} onFlagsChange={onFlagsChange} />
        ))}
      </div>
    </div>
  );
}

function LinhaContrato({ os, equipes, onSelect, onStatusChange, onFlagsChange }) {
  const pct = os.itens.length > 0
    ? Math.round(os.itens.reduce((a, i) => a + itemPercentual(i), 0) / os.itens.length)
    : 0;
  const statusColor = STATUS_COLORS[os.status] || "#94a3b8";
  const fin = finObra(os);
  const dias = diasDesdeContrato(os);
  return (
    <div onClick={() => onSelect(os.id)}
      title="Abrir este contrato"
      style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap", padding: "11px 22px", borderTop: "1px solid #eef2f7", cursor: "pointer" }}
      onMouseEnter={e => e.currentTarget.style.background = "#f1f5f9"}
      onMouseLeave={e => e.currentTarget.style.background = "transparent"}
    >
      <div style={{ background: "#1a1a1a", color: "#fff", borderRadius: 7, padding: "3px 11px", fontWeight: 800, fontSize: 14, minWidth: 54, textAlign: "center" }}>
        #{os.numero}
      </div>
      {precisaAlertaCompras(os) && (
        <span title="Falta comprar mais do que ainda vai receber deste contrato" style={{ fontSize: 15, lineHeight: 1 }}>🚩</span>
      )}
      <div style={{ flex: 1, minWidth: 170 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "#1e293b" }}>{os.obra || "—"}</div>
        <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 1 }}>
          {os.cidade || "—"} · A receber <Dinheiro v={fin.aReceber} />
          {dias !== null && <span style={{ color: corDias(dias), fontWeight: 800 }}> · ⏱ {dias}d</span>}
        </div>
        <EquipesDaObra ids={os.equipes} equipes={equipes} />
      </div>
      <div onClick={e => e.stopPropagation()}>
        <FlagsObra flags={os.flags} onChange={fs => onFlagsChange(os.id, fs)} size={11} />
      </div>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 10, color: "#94a3b8" }}>Itens</div>
        <div style={{ fontWeight: 800, fontSize: 14 }}>{os.itens.length}</div>
      </div>
      <div style={{ minWidth: 100 }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
          <span style={{ fontSize: 10, color: "#94a3b8" }}>Progresso</span>
          <span style={{ fontSize: 11, fontWeight: 700 }}>{pct}%</span>
        </div>
        <ProgressBar value={pct} height={7} />
      </div>
      <select
        value={os.status}
        onClick={e => e.stopPropagation()}
        onChange={e => { e.stopPropagation(); onStatusChange(os.id, e.target.value); }}
        style={{ background: statusColor + "22", color: statusColor, border: `1px solid ${statusColor}55`, borderRadius: 999, padding: "2px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
      >
        {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
      </select>
    </div>
  );
}

// Separar um contrato do grupo, devolvê-lo ao automático, ou juntar esta obra a outro grupo.
// A chave gravada em `obra.grupo` vence a automática por nome de cliente.
function ModalAgrupamento({ grupo, grupos, onFechar, onGrupoChange }) {
  const [destino, setDestino] = useState("");
  useEffect(() => { setDestino(""); }, [grupo]);
  if (!grupo) return null;

  const outros = grupos.filter(g => g.chave !== grupo.chave);
  const sozinha = grupo.contratos.length === 1;
  const separada = sozinha && String(grupo.contratos[0].grupo || "").startsWith("solo:");

  return (
    <Modal open={!!grupo} title="Agrupamento de contratos" onClose={onFechar} width={480}>
      <div style={{ fontSize: 12.5, color: "#475569", marginBottom: 14, lineHeight: 1.5 }}>
        Contratos do mesmo cliente andam juntos como uma obra só. O sistema agrupa sozinho pelo nome —
        aqui você corrige quando ele erra.
      </div>

      <div style={{ fontSize: 10.5, color: "#94a3b8", fontWeight: 800, textTransform: "uppercase", marginBottom: 6 }}>
        {sozinha ? "Esta obra" : `${grupo.contratos.length} contratos nesta obra`}
      </div>
      <div style={{ border: "1px solid #e2e8f0", borderRadius: 9, marginBottom: 16, overflow: "hidden" }}>
        {grupo.contratos.map(o => (
          <div key={o.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderBottom: "1px solid #f1f5f9" }}>
            <span style={{ fontWeight: 800, fontSize: 12.5, color: "#1a1a1a", minWidth: 52 }}>#{o.numero}</span>
            <span style={{ flex: 1, minWidth: 0, fontSize: 12, color: "#475569", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {o.obra || o.cliente}
            </span>
            {!sozinha && (
              <button onClick={() => onGrupoChange(o.id, "solo:" + o.id)}
                title="Tirar este contrato da obra — ele passa a ser uma obra própria"
                style={{ background: "#fff", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 7, padding: "4px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
                Separar
              </button>
            )}
          </div>
        ))}
      </div>

      {separada && (
        <button onClick={() => { onGrupoChange(grupo.contratos[0].id, ""); onFechar(); }}
          style={{ width: "100%", background: "#f1f5f9", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 12px", fontWeight: 700, fontSize: 12, cursor: "pointer", marginBottom: 14 }}>
          ↩ Voltar a agrupar pelo nome do cliente
        </button>
      )}

      <div style={{ fontSize: 10.5, color: "#94a3b8", fontWeight: 800, textTransform: "uppercase", marginBottom: 6 }}>
        Juntar a outra obra
      </div>
      <div style={{ fontSize: 11.5, color: "#94a3b8", marginBottom: 8, lineHeight: 1.45 }}>
        Para quando o nome do cliente foi escrito diferente nas duas propostas e o sistema não juntou.
        {!sozinha && " Move todos os contratos acima."}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <select value={destino} onChange={e => setDestino(e.target.value)}
          style={{ flex: 1, minWidth: 0, border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", fontSize: 12.5, background: "#fff", cursor: "pointer" }}>
          <option value="">— escolha a obra —</option>
          {outros.map(g => (
            <option key={g.chave} value={g.chave}>
              {g.nome} ({g.contratos.map(o => "#" + o.numero).join(", ")})
            </option>
          ))}
        </select>
        <button disabled={!destino}
          onClick={() => { grupo.contratos.forEach(o => onGrupoChange(o.id, destino)); onFechar(); }}
          style={{ background: destino ? "#1d4ed8" : "#e2e8f0", color: destino ? "#fff" : "#94a3b8", border: "none", borderRadius: 8, padding: "8px 16px", fontWeight: 700, fontSize: 12, cursor: destino ? "pointer" : "not-allowed" }}>
          Juntar
        </button>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
        <button onClick={onFechar}
          style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 7, padding: "7px 16px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Fechar</button>
      </div>
    </Modal>
  );
}

// ─── DASHBOARD ────────────────────────────────────────────────────────────────
// Tela de uma pasta (Em Andamento / Concluídas): lista completa daquele grupo, com busca, filtro,
// ordenação e arrastar — igual ao Dashboard de antes, só que operando num subconjunto por status.
// KPIs recalculados aqui em cima do subconjunto é o que dá o "percentual real de execução".
//
// A unidade da tela é o GRUPO (um cliente, um ou vários contratos), não a obra solta: é ele que
// filtra, ordena e arrasta. A pasta é decidida pelo grupo inteiro — enquanto sobrar um contrato
// aberto, a obra não está concluída e o grupo fica em Em Andamento com todos os contratos juntos.
function ObrasPasta({ obras: todas, pasta, onSelect, onStatusChange, onReorder, onFlagsChange, onGrupoChange, equipes, onNovoContrato }) {
  const gruposTodos = agruparObras(todas);
  const grupos = gruposTodos.filter(g => pasta === "concluidas" ? g.concluido : !g.concluido);
  const obras = grupos.flatMap(g => g.contratos);   // os contratos desta pasta, para os KPIs

  // Busca e filtro sobrevivem ao voltar de uma obra (sessão da aba); a ordenação, até ao recarregar.
  const [search, setSearch] = useEstadoSessao(`pasta.${pasta}.busca`, "");
  const [filterStatus, setFilterStatus] = useEstadoSessao(`pasta.${pasta}.status`, "Todos");
  // Ordem padrão vem de ⚙️ Configurações; como nas seções, o padrão entra na chave da preferência.
  const { cfg } = useConfig();
  const chaveOrdem = "dash.sortBy." + cfg.ordemLista;
  const [ordemEst, setOrdemEst] = useState(() => ({ chave: chaveOrdem, v: lerPref(chaveOrdem, cfg.ordemLista) }));
  if (ordemEst.chave !== chaveOrdem) setOrdemEst({ chave: chaveOrdem, v: lerPref(chaveOrdem, cfg.ordemLista) });
  const sortBy = ordemEst.v; // ordem | numero | nome | pct | itens | pecas
  const setSortBy = v => setOrdemEst(e => ({ ...e, v }));
  const [sortDir, setSortDir] = useState(() => lerPref("dash.sortDir", "asc")); // asc | desc
  useEffect(() => { gravarPref(ordemEst.chave, ordemEst.v); }, [ordemEst]);
  useEffect(() => { gravarPref("dash.sortDir", sortDir); }, [sortDir]);
  // Ref (não estado): o navegador decide se o arrasto pode começar no próprio mousedown,
  // antes de qualquer re-render do React — um estado aqui chegaria tarde demais.
  const dragArmed = useRef(null);                   // chave do grupo com alça pressionada
  const [dragId, setDragId] = useState(null);       // chave do grupo sendo arrastado
  const [overId, setOverId] = useState(null);       // chave do grupo sob o cursor
  const [agrupando, setAgrupando] = useState(null); // grupo com o modal de agrupamento aberto

  // Capas dos cards: bucket privado, então as URLs assinadas vêm de uma vez (e em cache).
  const [capas, setCapas] = useState({});
  // Obra sem capa escolhida usa a primeira foto dos anexos (fetchFotosCapa).
  const [fotosCapa, setFotosCapa] = useState({});
  useEffect(() => { fetchFotosCapa().then(setFotosCapa); }, []);
  const capaDe = o => o.capa?.path || fotosCapa[o.id] || "";
  const chaveCapas = todas.map(capaDe).filter(Boolean).join("|");
  useEffect(() => {
    if (!chaveCapas) return;
    let cancel = false;
    urlsComCache(chaveCapas.split("|")).then(u => { if (!cancel) setCapas(u); }).catch(err => console.warn("capas:", err.message));
    return () => { cancel = true; };
  }, [chaveCapas]);

  // Um grupo casa se QUALQUER contrato dele casar — o grupo nunca se parte por busca ou filtro.
  const q = search.toLowerCase();
  const contratoCasa = (o) =>
    (!q || (o.cliente || "").toLowerCase().includes(q) || String(o.numero || "").includes(q)
      || (o.obra || "").toLowerCase().includes(q) || (o.cidade || "").toLowerCase().includes(q))
    && (filterStatus === "Todos" || o.status === filterStatus);
  const filtered = grupos.filter(g => g.contratos.some(contratoCasa));

  // Ordenação escolhida (base crescente + direção). "ordem" = ordem manual/arrastar.
  // Sempre ordena explicitamente pelo campo `ordem` (com o mesmo fallback usado na carga inicial)
  // em vez de confiar na posição do array — assim funciona não importa como o estado foi atualizado.
  const dirF = sortDir === "asc" ? 1 : -1;
  const menorNumero = (g) => Math.min(...g.contratos.map(o => Number(o.numero) || 0));
  const displayed = sortBy === "ordem" ? [...filtered].sort((a, b) => a.ordem - b.ordem) : [...filtered].sort((a, b) => {
    let r = 0;
    switch (sortBy) {
      case "numero": r = menorNumero(a) - menorNumero(b); break;
      case "nome":   r = a.nome.localeCompare(b.nome, "pt-BR"); break;
      case "pct":    r = a.pct - b.pct; break;
      case "itens":  r = a.itens - b.itens; break;
      case "pecas":  r = a.pecas - b.pecas; break;
    }
    return r * dirF;
  });

  // Reordenar (arrastar) só faz sentido na lista completa e na ordem manual
  const canReorder = !search && filterStatus === "Todos" && sortBy === "ordem";

  function limparDrag() { setDragId(null); setOverId(null); dragArmed.current = null; }

  // Arrasta GRUPO, não contrato: é isso que mantém os contratos do mesmo cliente grudados.
  function handleDrop(targetChave) {
    if (!dragId || dragId === targetChave) { limparDrag(); return; }
    // Insere sempre ANTES do alvo, igual à linha preta que marca o ponto de soltura.
    // Usa `displayed` (já ordenado) — não a lista crua, que preserva a ordem de carregamento e
    // fica dessincronizada da tela assim que algum `ordem` muda.
    const restantes = displayed.filter(g => g.chave !== dragId);
    const to = restantes.findIndex(g => g.chave === targetChave);
    if (to < 0) { limparDrag(); return; }
    const arrastado = displayed.find(g => g.chave === dragId);
    restantes.splice(to, 0, arrastado);
    // Achata para ids: handleReorder grava `ordem` = índice, então os contratos de um mesmo grupo
    // recebem índices consecutivos e não têm como se separar depois.
    onReorder(restantes.flatMap(g => g.contratos.map(c => c.id)));
    limparDrag();
  }

  const totalPecas = obras.reduce((a, o) => a + o.itens.reduce((b, i) => b + (i.qtd || 0), 0), 0);
  const progMedio  = obras.length > 0
    ? Math.round(obras.reduce((a, o) => a + (o.itens.length > 0 ? o.itens.reduce((b, i) => b + itemPercentual(i), 0) / o.itens.length : 0), 0) / obras.length)
    : 0;

  return (
    <div style={{ padding: "24px 28px" }}>
      {/* KPI cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginBottom: 24 }}>
        {[
          { label: "Total de Obras", value: grupos.length, sub: `${obras.length} contrato${obras.length === 1 ? "" : "s"} · ${obras.reduce((a,o)=>a+o.itens.length,0)} itens`, accent: "#1a1a1a" },
          { label: "Total de Peças", value: totalPecas, sub: "em todas as obras", accent: "#c9a227" },
          { label: "Progresso Médio", value: `${progMedio}%`, sub: "de todas as obras", accent: "#10b981" },
        ].map(({ label, value, sub, accent }) => (
          <div key={label} style={{ background: "#fff", borderRadius: 12, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.07)", borderLeft: `4px solid ${accent}` }}>
            <div style={{ fontSize: 11, color: "#94a3b8", fontWeight: 700, textTransform: "uppercase" }}>{label}</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: accent }}>{value}</div>
            <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>{sub}</div>
          </div>
        ))}
      </div>

      {/* Panorama financeiro desta pasta */}
      <PanoramaFinanceiro obras={obras} />

      {/* Search + filter bar */}
      <div style={{ display: "flex", gap: 12, marginBottom: 18, flexWrap: "wrap" }}>
        <input
          type="search"
          placeholder="Buscar por cliente, número ou obra..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ flex: 1, minWidth: 240, border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 14px", fontSize: 13, outline: "none" }}
        />
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}
          style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 14px", fontSize: 13, background: "#fff", cursor: "pointer" }}>
          <option value="Todos">Todos os status</option>
          {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={sortBy} onChange={e => setSortBy(e.target.value)} title="Ordenar por"
          style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 14px", fontSize: 13, background: "#fff", cursor: "pointer" }}>
          <option value="ordem">↕ Ordem manual</option>
          <option value="numero"># Número</option>
          <option value="nome">Nome (A-Z)</option>
          <option value="pct">% Execução</option>
          <option value="itens">Itens</option>
          <option value="pecas">Peças</option>
        </select>
        {sortBy !== "ordem" && (
          <button onClick={() => setSortDir(d => d === "asc" ? "desc" : "asc")}
            title={sortDir === "asc" ? "Crescente (menor → maior)" : "Decrescente (maior → menor)"}
            style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 12px", fontSize: 13, background: "#fff", cursor: "pointer", fontWeight: 700, color: "#1a1a1a" }}>
            {sortDir === "asc" ? "↑ Crescente" : "↓ Decrescente"}
          </button>
        )}
        <div style={{ fontSize: 13, color: "#94a3b8", display: "flex", alignItems: "center" }}>
          {displayed.length} de {grupos.length} obras
        </div>
        {onNovoContrato && (
          <button onClick={onNovoContrato}
            style={{ marginLeft: "auto", background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 8, padding: "8px 16px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
            + Novo cliente / contrato
          </button>
        )}
      </div>

      {/* Cards — a unidade é o grupo. Com um contrato só, o card é o de sempre. */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {displayed.map(g => {
          const isDragging = dragId === g.chave;
          const isOver = overId === g.chave && dragId && dragId !== g.chave;
          const dragProps = {
            draggable: canReorder,
            onDragStart: e => {
              // Só arrasta se o gesto começou na alça ☰ (evita arrastar clicando no card inteiro)
              if (dragArmed.current !== g.chave) { e.preventDefault(); return; }
              setDragId(g.chave);
              if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", g.chave); }
            },
            onDragOver: e => { if (canReorder && dragId) { e.preventDefault(); setOverId(g.chave); } },
            onDrop: e => { e.preventDefault(); handleDrop(g.chave); },
            onDragEnd: limparDrag,
          };
          const alca = canReorder
            ? <AlcaArrasto onArmar={() => { dragArmed.current = g.chave; }} onDesarmar={() => { dragArmed.current = null; }} />
            : null;
          const comum = {
            equipes, onSelect, onStatusChange, onFlagsChange,
            onAbrirGrupo: () => setAgrupando(g),
            alca, dragProps, isDragging, isOver,
          };
          const capaUrl = g.contratos.map(o => capas[capaDe(o)]).find(Boolean);
          return g.contratos.length === 1
            ? <CardObra key={g.chave} os={g.contratos[0]} {...comum} capaUrl={capaUrl} />
            : <CardGrupo key={g.chave} g={g} {...comum} capaUrl={capaUrl} />;
        })}
        {displayed.length === 0 && (
          <div style={{ textAlign: "center", padding: 60, color: "#94a3b8", fontSize: 15 }}>
            Nenhuma obra encontrada
          </div>
        )}
      </div>

      <ModalAgrupamento grupo={agrupando} grupos={gruposTodos} onFechar={() => setAgrupando(null)}
        onGrupoChange={onGrupoChange} />
    </div>
  );
}

// Tela inicial de Obras: só os KPIs de tudo (sem separar por status) + as duas pastas.
// A lista de obras em si mora dentro de cada pasta (ObrasPasta, acima).
function Dashboard({ obras, obrasTodas = obras, onAbrirPasta, onNovoContrato }) {
  const totalPecas = obras.reduce((a, o) => a + o.itens.reduce((b, i) => b + (i.qtd || 0), 0), 0);
  const progMedio  = obras.length > 0
    ? Math.round(obras.reduce((a, o) => a + (o.itens.length > 0 ? o.itens.reduce((b, i) => b + itemPercentual(i), 0) / o.itens.length : 0), 0) / obras.length)
    : 0;
  // Conta OBRAS (grupos de contrato), não propostas. Um grupo só é concluído quando todos os
  // seus contratos estão — enquanto sobra um aberto, a obra continua em andamento.
  const grupos = agruparObras(obras);
  const emAndamento = grupos.filter(g => !g.concluido).length;
  const concluidas = grupos.length - emAndamento;

  return (
    <div style={{ padding: "24px 28px" }}>
      {onNovoContrato && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 16 }}>
          <button onClick={onNovoContrato}
            style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 8, padding: "9px 18px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
            + Novo cliente / contrato
          </button>
        </div>
      )}
      {/* KPI cards — todas as obras, sem filtro por pasta */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginBottom: 24 }}>
        {[
          { label: "Total de Obras", value: grupos.length, sub: `${obras.length} contrato${obras.length === 1 ? "" : "s"} · ${obras.reduce((a,o)=>a+o.itens.length,0)} itens`, accent: "#1a1a1a" },
          { label: "Total de Peças", value: totalPecas, sub: "em todas as obras", accent: "#c9a227" },
          { label: "Progresso Médio", value: `${progMedio}%`, sub: "de todas as obras", accent: "#10b981" },
        ].map(({ label, value, sub, accent }) => (
          <div key={label} style={{ background: "#fff", borderRadius: 12, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.07)", borderLeft: `4px solid ${accent}` }}>
            <div style={{ fontSize: 11, color: "#94a3b8", fontWeight: 700, textTransform: "uppercase" }}>{label}</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: accent }}>{value}</div>
            <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>{sub}</div>
          </div>
        ))}
      </div>

      {/* Panorama financeiro — todas as obras */}
      <PanoramaFinanceiro obras={obras} />

      {/* Pastas */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
        {[
          { key: "andamento", label: "Em Andamento", count: emAndamento, sub: "obras ativas — aguardando, em andamento e atrasadas", accent: "#3b82f6" },
          { key: "concluidas", label: "Concluídas", count: concluidas, sub: "obras finalizadas — arquivo", accent: "#10b981" },
        ].map(({ key, label, count, sub, accent }) => (
          <div key={key} onClick={() => onAbrirPasta(key)}
            style={{ background: "#fff", borderRadius: 12, padding: 24, boxShadow: "0 1px 4px rgba(0,0,0,0.07)", borderLeft: `4px solid ${accent}`, cursor: "pointer", transition: "box-shadow 0.15s" }}
            onMouseEnter={e => e.currentTarget.style.boxShadow = "0 4px 16px rgba(0,0,0,0.12)"}
            onMouseLeave={e => e.currentTarget.style.boxShadow = "0 1px 4px rgba(0,0,0,0.07)"}>
            <div style={{ fontSize: 32 }}>📁</div>
            <div style={{ fontWeight: 800, fontSize: 18, color: "#1e293b", marginTop: 8 }}>{label}</div>
            <div style={{ fontSize: 13, color: "#64748b", marginTop: 2 }}>{sub}</div>
            <div style={{ fontSize: 28, fontWeight: 800, color: accent, marginTop: 10 }}>{count}</div>
          </div>
        ))}
      </div>

      {/* Arquivo: fora de todas as contas acima. Contam contratos, não grupos. */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
        {[
          { key: "arquivadas", label: "🗄 Arquivadas", n: obrasTodas.filter(o => o.arquivo?.estado === "arquivada").length },
          { key: "excluidas", label: "🗑 Excluídas", n: obrasTodas.filter(o => o.arquivo?.estado === "excluida").length },
        ].map(({ key, label, n }) => (
          <button key={key} onClick={() => onAbrirPasta(key)}
            style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 14px", fontSize: 13, fontWeight: 700, color: "#475569", cursor: "pointer" }}>
            {label} <span style={{ color: "#94a3b8", fontWeight: 600 }}>({n})</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── ORDEM DE SERVIÇO ─────────────────────────────────────────────────────────
// A O.S. é a folha impressa da agenda do calendário — o que foi distribuído à mão em
// obra x equipe. Não sai das datas da obra (isso deduzia o dia errado) e não é salva
// nem numerada: o registro do que foi feito é a própria agenda.
function composicaoDe(equipe) {
  if (!equipe) return "";
  return equipe.integrantes && equipe.integrantes.length
    ? equipe.integrantes.join(" E ").toUpperCase()
    : (equipe.nome || "").toUpperCase();
}

// Serviços do período agrupados por equipe, na ordem do cadastro. O último grupo pode ser
// o balde dos serviços cuja equipe foi excluída — eles saem numa folha à parte em vez de
// desaparecerem calados da impressão.
function agruparPorEquipe(agenda, equipes, inicio, fim) {
  const noPeriodo = (agenda || [])
    .filter(a => a.dia >= inicio && a.dia <= fim)
    .sort((a, b) => a.dia.localeCompare(b.dia) || (a.ordem || 0) - (b.ordem || 0));
  const grupos = [];
  for (const eq of equipes) {
    const linhas = noPeriodo.filter(a => a.equipeId === eq.id);
    if (linhas.length) grupos.push({ equipe: eq, linhas });
  }
  const orfaos = noPeriodo.filter(a => !equipes.some(e => e.id === a.equipeId));
  if (orfaos.length) grupos.push({ equipe: null, linhas: orfaos });
  return grupos;
}

function OrdemServicoPrint({ agenda, obras, equipes, inicio, fim, onBack }) {
  const grupos = agruparPorEquipe(agenda, equipes, inicio, fim);
  const emissao = hoje();
  const umDia = inicio === fim;

  const th = { padding: "7px 8px", fontSize: 10, fontWeight: 800, textAlign: "left", textTransform: "uppercase", letterSpacing: 0.4, borderBottom: "2px solid #1a1a1a", whiteSpace: "nowrap" };
  const td = { padding: "7px 8px", fontSize: 11.5, borderBottom: "1px solid #e2e8f0", verticalAlign: "top" };

  return (
    <div style={{ background: "#fff", minHeight: "100vh", padding: "20px 24px" }}>
      <div className="no-print" style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18, flexWrap: "wrap" }}>
        <button onClick={onBack} style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 8, padding: "8px 16px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>← Voltar</button>
        <span style={{ fontSize: 12.5, color: "#64748b" }}>
          {grupos.length} folha(s) — uma por equipe. Cada uma começa numa página nova.
        </span>
        <button onClick={() => window.print()} style={{ marginLeft: "auto", background: "#c9a227", color: "#fff", border: "none", borderRadius: 8, padding: "8px 18px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>🖨️ Imprimir</button>
      </div>

      {grupos.length === 0 && (
        <div style={{ textAlign: "center", padding: 60, color: "#94a3b8", fontSize: 14 }}>
          Nenhum serviço agendado neste período.
        </div>
      )}

      {grupos.map((g, gi) => (
        <div key={g.equipe ? g.equipe.id : "sem-equipe"}
          style={{ pageBreakBefore: gi > 0 ? "always" : "auto", marginBottom: 40 }}>

          <div style={{ textAlign: "center", marginBottom: 4 }}>
            <div style={{ fontSize: 19, fontWeight: 800, letterSpacing: 1, color: "#1a1a1a" }}>ORDEM DE SERVIÇO</div>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, background: "#f1f5f9", border: "1px solid #cbd5e1", borderRadius: 6, padding: "7px 12px", fontSize: 11.5, fontWeight: 700, marginBottom: 8, flexWrap: "wrap" }}>
            <span>{umDia ? `DIA: ${fmtDate(inicio)}` : `PERÍODO: ${fmtDate(inicio)} a ${fmtDate(fim)}`}</span>
            <span>EMISSÃO: {fmtDate(emissao)}</span>
          </div>
          <div style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: g.equipe ? g.equipe.cor : "#dc2626" }}>
              {g.equipe
                ? (/^EQUIPE/i.test(g.equipe.nome) ? g.equipe.nome.toUpperCase() : `EQUIPE ${g.equipe.nome.toUpperCase()}`)
                : "SEM EQUIPE — serviços de equipe excluída"}
            </div>
            {g.equipe && composicaoDe(g.equipe) && (
              <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                COMPOSIÇÃO: {composicaoDe(g.equipe)}
              </div>
            )}
          </div>

          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>Dia</th>
                <th style={th}>Obra</th>
                <th style={th}>Endereço</th>
                <th style={th}>Referência</th>
                <th style={th}>Horário</th>
                <th style={th}>Descrição</th>
              </tr>
            </thead>
            <tbody>
              {g.linhas.map((ag, i) => {
                const itens = itensDoAgendamento(ag, obras);
                const fundo = i % 2 ? "#f8fafc" : "#fff";
                // Sem itens, a linha fecha com a borda de sempre. Com itens, a borda passa para a
                // linha de baixo, que ocupa a largura toda — na coluna Descrição não cabia.
                const tdLinha = itens.length ? { ...td, borderBottom: "none" } : td;
                return (
                <Fragment key={ag.id}>
                  <tr style={{ background: fundo, pageBreakInside: "avoid" }}>
                    <td style={{ ...tdLinha, whiteSpace: "nowrap", fontWeight: 700 }}>{fmtDiaSemana(ag.dia)}</td>
                    <td style={{ ...tdLinha, fontWeight: 600 }}>{tituloAgendamento(ag, obras)}</td>
                    <td style={tdLinha}>{ag.endereco || "—"}</td>
                    <td style={tdLinha}>{ag.referencia || "—"}</td>
                    <td style={{ ...tdLinha, whiteSpace: "nowrap" }}>
                      {ag.periodo}{ag.horaObs ? ` · ${ag.horaObs}` : ""}
                    </td>
                    <td style={tdLinha}>{ag.descricao || "—"}</td>
                  </tr>
                  {itens.length > 0 && (
                    <tr style={{ background: fundo, pageBreakInside: "avoid" }}>
                      <td colSpan={6} style={{ padding: "0 8px 9px", borderBottom: "1px solid #e2e8f0" }}>
                        <div style={{ fontSize: 9.5, fontWeight: 800, color: "#475569", textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 2 }}>
                          Itens a montar ({itens.length})
                        </div>
                        {itens.map(it => (
                          <div key={it.id} style={{ fontSize: 11, color: "#1e293b", lineHeight: 1.45 }}>• {descreveItem(it)}</div>
                        ))}
                      </td>
                    </tr>
                  )}
                </Fragment>
                );
              })}
            </tbody>
          </table>

          <div style={{ display: "flex", gap: 30, marginTop: 44, flexWrap: "wrap" }}>
            {["Responsável pela Equipe", "Supervisor / Aprovação", "Cliente / Obra"].map(t => (
              <div key={t} style={{ flex: 1, minWidth: 170, textAlign: "center" }}>
                <div style={{ borderTop: "1px solid #1a1a1a", paddingTop: 5, fontSize: 10.5, color: "#475569" }}>{t}</div>
              </div>
            ))}
          </div>
          <div style={{ textAlign: "center", fontSize: 9.5, color: "#94a3b8", marginTop: 14 }}>
            CENTAURO — Agenda de Serviços {emissao.split("-")[0]} | Documento gerado automaticamente
          </div>
        </div>
      ))}
    </div>
  );
}


// ─── MENU LATERAL ─────────────────────────────────────────────────────────────
// Quem tem o acesso "Vê valores" entra com os R$ abertos (Sigilo.jsx). Fica dentro do
// ComunicacaoProvider, que é onde o perfil de quem entrou é conhecido.
function LiberaValores() {
  const com = useComunicacao();
  const { liberarSempre } = useSigilo();
  const sim = !!(com?.acessosAtivos && com.temAcesso("ver_valores"));
  useEffect(() => { liberarSempre(sim); }, [sim]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => liberarSempre(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function SideMenu({ open, onClose, onNav, onImport, onExportar, current, nAvisos = 0, nAprovacoes = 0, negs = [] }) {
  const { cfg } = useConfig();
  const com = useComunicacao();
  const todos = [
    { key: "dashboard", label: "Obras", icon: "🏠" },
    { key: "comercial", label: "Comercial", icon: "💼", badge: contarPendentesComercial(negs, com), dica: "Negociações esperando por você" },
    { key: "avisos", label: "Central de avisos", icon: "⚠️", badge: nAvisos },
    // Só para quem aprova compras (acesso dado pelo master).
    ...(com?.acessosAtivos && com.temAcesso("aprova_compras") ? [{ key: "aprovacoes", label: "Aprovações de compra", icon: "✅", badge: nAprovacoes, dica: "Compras esperando aprovação" }] : []),
    { key: "relatorios", label: "Relatórios", icon: "📈" },
    ...(com?.ativo ? [{ key: "mensagens", label: "Mensagens", icon: "✉️", badge: com.naoLidasMsg, dica: "Mensagens não lidas" }] : []),
    { key: "calendar", label: "Calendário", icon: "📅" },
    { key: "diario", label: "Diário de Obras", icon: "📓" },
    { key: "equipes", label: "Equipes", icon: "👷" },
    { key: "estoque", label: "Estoque", icon: "📦" },
    { key: "cronogramas", label: "Cronograma", icon: "📊" },
    { key: "orcamentos", label: "Orçamentos", icon: "🧾" },
    { key: "financeiro", label: "Financeiro", icon: "🔒" },
  ];
  // Itens escondidos em ⚙️ Configurações saem do menu (a tela continua existindo).
  const items = todos.filter(it => !cfg.menuOculto.includes(it.key));
  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", opacity: open ? 1 : 0, pointerEvents: open ? "auto" : "none", transition: "opacity .2s", zIndex: 40 }} />
      <div style={{ position: "fixed", top: 0, left: 0, bottom: 0, width: 264, background: "#1a1a1a", transform: open ? "translateX(0)" : "translateX(-100%)", transition: "transform .25s ease", zIndex: 41, display: "flex", flexDirection: "column", padding: "16px 0", overflowY: "auto", overscrollBehavior: "contain", boxShadow: open ? "4px 0 24px rgba(0,0,0,0.3)" : "none" }}>
        <div style={{ flexShrink: 0, padding: "0 20px 14px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <img src={logoWhite} alt="Centauro" style={{ height: 28 }} />
          <button onClick={onClose} style={{ background: "transparent", color: "#9ca3af", border: "none", fontSize: 24, lineHeight: 1, cursor: "pointer" }}>×</button>
        </div>
        <div style={{ flexShrink: 0, borderTop: "1px solid #333", margin: "4px 0 8px" }} />
        {items.map(it => (
          <button key={it.key} onClick={() => onNav(it.key)}
            style={{ flexShrink: 0, textAlign: "left", background: current === it.key ? "#2a2a2a" : "transparent", color: current === it.key ? "#fff" : "#d1d5db", border: "none", borderLeftWidth: 3, borderLeftStyle: "solid", borderLeftColor: current === it.key ? "#c9a227" : "transparent", padding: "13px 22px", fontSize: 14, fontWeight: 600, cursor: "pointer", display: "flex", gap: 12, alignItems: "center" }}>
            <span style={{ fontSize: 16 }}>{it.icon}</span> {it.label}
            {it.badge > 0 && (
              <span title={it.dica || "Obras com pendência crítica"} style={{ marginLeft: "auto", background: "#dc2626", color: "#fff", borderRadius: 999, padding: "1px 8px", fontSize: 11, fontWeight: 800 }}>{it.badge}</span>
            )}
          </button>
        ))}
        <div style={{ flexShrink: 0, borderTop: "1px solid #333", margin: "8px 0" }} />
        <button onClick={onImport}
          style={{ flexShrink: 0, textAlign: "left", background: "transparent", color: "#c9a227", border: "none", padding: "13px 22px", fontSize: 14, fontWeight: 700, cursor: "pointer", display: "flex", gap: 12, alignItems: "center" }}>
          <span style={{ fontSize: 16 }}>📄</span> Importar PDF
        </button>
        <button onClick={onExportar} title="Baixa um arquivo com todos os dados do banco (os arquivos anexados ficam no Storage)"
          style={{ flexShrink: 0, textAlign: "left", background: "transparent", color: "#9ca3af", border: "none", padding: "13px 22px", fontSize: 14, fontWeight: 700, cursor: "pointer", display: "flex", gap: 12, alignItems: "center" }}>
          <span style={{ fontSize: 16 }}>💾</span> Exportar dados (backup)
        </button>
        <button onClick={() => onNav("configuracoes")} title="Configurações do app (pede senha)"
          style={{ flexShrink: 0, textAlign: "left", background: current === "configuracoes" ? "#2a2a2a" : "transparent", color: current === "configuracoes" ? "#fff" : "#9ca3af", border: "none", padding: "13px 22px", fontSize: 14, fontWeight: 700, cursor: "pointer", display: "flex", gap: 12, alignItems: "center" }}>
          <span style={{ fontSize: 16 }}>⚙️</span> Configurações
        </button>
        <div style={{ marginTop: "auto", padding: "12px 22px", fontSize: 11, color: "#6b7280" }}>Centauro — Gestão de Obras</div>
      </div>
    </>
  );
}

// ─── FINANCEIRO (protegido por senha) ─────────────────────────────────────────
// A senha é a mesma do olho (Sigilo.jsx): liberar aqui mostra os valores no app inteiro, e vice-versa.
// ─── CRONOGRAMA COMERCIAL (mini MS Project) ──────────────────────────────────
function clampPercent(v) { return Math.max(0, Math.min(100, Math.round(Number(v) || 0))); }
function clampDuracao(v) { return Math.max(0, Math.min(999, Math.round((Number(v) || 0) * 10) / 10)); }

// Campo de % sem zero à esquerda. Com `type="number"`, digitar 35 num campo em 0 mostrava "035":
// o React não reescreve o DOM quando Number("035") === 35. Como texto numérico ele reescreve, e o
// foco seleciona o valor para a digitação substituir em vez de somar dígitos.
function InputPercent({ valor, onChange, style, ...resto }) {
  return (
    <input type="text" inputMode="numeric" value={String(valor ?? 0)} {...resto}
      onFocus={e => e.target.select()}
      onChange={e => onChange(clampPercent(e.target.value.replace(/\D/g, "")))}
      style={style} />
  );
}

// Dia e hora separados, sem borda até o foco: lê como texto e mostra a hora, coisa que o
// datetime-local estreito cortava. `valor` e `onChange` usam "YYYY-MM-DDTHH:mm".
function InputDataHora({ valor, onChange, disabled, cor = "#1e293b", title, horaPadrao = "08:00" }) {
  const [dia = "", hora = ""] = (valor || "").split("T");
  const campo = { border: "1px solid transparent", borderRadius: 4, background: "transparent", fontSize: 11.5, color: cor, padding: "1px 2px", fontFamily: "inherit", cursor: disabled ? "not-allowed" : "text" };
  const foco = e => { if (!disabled) e.target.style.borderColor = "#cbd5e1"; };
  const sai = e => { e.target.style.borderColor = "transparent"; };
  return (
    <span title={title} onClick={e => e.stopPropagation()} style={{ display: "inline-flex", alignItems: "center", gap: 1 }}>
      <input type="date" value={dia} disabled={disabled} onFocus={foco} onBlur={sai}
        onChange={e => { if (e.target.value) onChange(`${e.target.value}T${hora || horaPadrao}`); }}
        style={{ ...campo, width: 114 }} />
      <input type="time" value={hora} disabled={disabled} onFocus={foco} onBlur={sai}
        onChange={e => { if (e.target.value && dia) onChange(`${dia}T${e.target.value}`); }}
        style={{ ...campo, width: 78 }} />
    </span>
  );
}

function novoCronograma(titulo, obra) {
  const hoje = hojeISO();
  return {
    id: "cr_" + Date.now(),
    titulo: titulo || "Novo Cronograma",
    obraId: obra ? obra.id : null,
    cliente: obra ? obra.cliente : "",
    config: { ...CONFIG_PADRAO, dataBase: hoje },
    tasks: [{ id: 1, nivel: 0, nome: titulo || "Projeto", durValor: 1, durUnid: "dias", percent: 0, predecessoras: [], inicioManual: "" }],
  };
}

// Modelo padrão de cronograma gerado a partir dos itens já extraídos de uma obra.
const GRUPOS_PRODUCAO = ["Corte", "Usinagem", "Montagem", "Expedição"];
const GRUPOS_INSTALACAO = ["Transporte", "Instalação", "Regulagem", "Acabamento"];

function nomeCurtoItem(item) {
  const base = (item.descricao || item.tipo || "Item").split("|")[0].trim() || "Item";
  return base.length > 60 ? base.slice(0, 57) + "…" : base;
}

// Cada tarefa por item leva `itemId` e `etapa`: é o que liga o cronograma à tela da obra (datas do
// item), ao diário (atividade do dia) e às etapas do item (aprovar o diário com 100% marca a etapa).
const ETAPA_DO_GRUPO = { Corte: "Produção", Usinagem: "Produção", Montagem: "Produção", "Expedição": "Produção",
  Transporte: "Instalação", "Instalação": "Instalação", Regulagem: "Instalação", Acabamento: "Acabamentos" };

function novoCronogramaComModelo(titulo, obra, temVidros) {
  const hoje = hojeISO();
  const nomeObra = (obra?.obra || "").trim() || titulo || "Projeto";
  const itens = obra?.itens || [];
  const tasks = [];
  let nextId = 1;
  const push = (nivel, nome, extra = {}) => {
    const id = nextId++;
    tasks.push({ id, nivel, nome, durValor: 1, durUnid: "dias", percent: 0, predecessoras: [], inicioManual: "", comentario: "", ...extra });
    return id;
  };

  push(0, nomeObra);

  push(1, "Suprimentos");
  const idMetais = push(2, "Metais");
  push(2, "Acessórios");
  if (temVidros) push(2, "Vidros");

  // Cada item anda em sequência pelos grupos (Corte → … → Acabamento), como no MS Project; o
  // primeiro grupo da produção espera os Metais. Itens diferentes correm em paralelo.
  const anterior = {}; // itemId → id da tarefa do grupo anterior
  const porItem = (grupo, item) => {
    const dep = anterior[item.id] ?? (grupo === GRUPOS_PRODUCAO[0] ? idMetais : null);
    // A data que já existia no item (o agendamento antigo da tela da obra) vira a Instalação fixada.
    const antigo = grupo === "Instalação" && item.inicio
      ? { inicioManual: `${item.inicio}T${CONFIG_PADRAO.expediente[0]}`, inicioFixo: true, durValor: Number(item.diasExec) > 0 ? Number(item.diasExec) : 1 }
      : {};
    anterior[item.id] = push(3, nomeCurtoItem(item), {
      descricaoCompleta: item.descricao || "", itemId: item.id, etapa: ETAPA_DO_GRUPO[grupo],
      predecessoras: dep ? [{ id: dep, tipo: "TI" }] : [], ...antigo,
    });
  };

  push(1, "Produção");
  for (const grupo of GRUPOS_PRODUCAO) {
    push(2, grupo);
    for (const item of itens) porItem(grupo, item);
  }

  push(1, "Instalação");
  for (const grupo of GRUPOS_INSTALACAO) {
    push(2, grupo);
    for (const item of itens) porItem(grupo, item);
  }

  return {
    id: "cr_" + Date.now(),
    titulo: titulo || nomeObra,
    obraId: obra ? obra.id : null,
    cliente: obra ? obra.cliente : "",
    config: { ...CONFIG_PADRAO, dataBase: obra?.dataInicio || hoje },
    tasks: renumerarIds(tasks),
  };
}
const CR_ROW_H = 28;
const CR_DAY_MS = 86400000;

// Ordem do macro: por criação (o id é "cr_<timestamp>"), não pelo `updated_at desc` que vem do
// banco — o número da linha é o que se digita na coluna Pred., então precisa ser estável.
function ordemMacro(cronogramas) {
  const ts = c => Number(String(c.id).replace(/^cr_/, "")) || 0;
  return [...cronogramas].sort((a, b) => ts(a) - ts(b) || String(a.id).localeCompare(String(b.id)));
}

// Input de predecessoras com rascunho local: sem ele, digitar "1," seria reescrito para "1"
// no meio da digitação, porque o valor exibido é derivado da lista já normalizada.
function PredInput({ valor, onCommit, titulo, width = 52 }) {
  const [txt, setTxt] = useState(valor);
  useEffect(() => { setTxt(valor); }, [valor]);
  return (
    <input value={txt} title={titulo} placeholder="—"
      onClick={e => e.stopPropagation()}
      onChange={e => setTxt(e.target.value)}
      onBlur={() => onCommit(txt)}
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
      style={{ border: "1px solid #e2e8f0", borderRadius: 5, padding: "2px 5px", fontSize: 12, boxSizing: "border-box", width, textAlign: "center" }} />
  );
}

function CronogramaMacroView({ cronogramas, obras, macro, onNovo, onNovoComModelo, onAbrir, onExcluir, onChange }) {
  const [criando, setCriando] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [obraId, setObraId] = useState("");
  const [perguntarVidros, setPerguntarVidros] = useState(false);
  const [aviso, setAviso] = useState("");
  const [excluirId, setExcluirId] = useState(null);
  const COL = { id: 30, nome: 292, dur: 84, pct: 46, ini: 104, term: 104, pred: 60, del: 30 };
  const GRID_W = Object.values(COL).reduce((a, b) => a + b, 0);
  const escala = useEscalaTempo({ chave: "crono.zoom.macro", padrao: 12, offsetX: GRID_W });

  const obraSelecionada = obras.find(o => o.id === obraId) || null;

  // Com obra vinculada o título é opcional: assume "Proposta <nº>", que já era a
  // convenção dos cronogramas existentes. Sem obra e sem título não há o que criar.
  const tituloPadrao = obraSelecionada ? `Proposta ${obraSelecionada.numero}` : "";
  function tituloFinal() { return titulo.trim() || tituloPadrao; }

  function limpar() {
    setPerguntarVidros(false); setCriando(false);
    setTitulo(""); setObraId(""); setAviso("");
  }

  function criar() {
    const t = tituloFinal();
    if (!t) { setAviso("Dê um título ao cronograma, ou vincule uma obra para ele herdar o nome."); return; }
    onNovo(t, obraSelecionada);
    limpar();
  }
  function criarComModelo() {
    if (!obraSelecionada) { setAviso("Escolha a obra: o modelo é gerado a partir dos itens dela."); return; }
    setAviso(""); setPerguntarVidros(true);
  }
  function confirmarModelo(temVidros) {
    onNovoComModelo(tituloFinal(), obraSelecionada, temVidros);
    limpar();
  }

  // ── linhas do macro: um cronograma por linha ──
  const lista = ordemMacro(cronogramas);
  // Atraso projetado por obra (planejado × realizado das tarefas) — derivado, nunca gravado.
  const atrasoPorObra = useMemo(() => {
    const m = {};
    for (const id of new Set(cronogramas.map(c => c.obraId).filter(Boolean))) m[id] = andamentoObra(cronogramas, macro, id).atrasoDias;
    return m;
  }, [cronogramas, macro]);
  const numeroPorId = {};
  lista.forEach((c, i) => { numeroPorId[c.id] = i + 1; });
  const tituloPorId = {};
  lista.forEach(c => { tituloPorId[c.id] = c.titulo; });

  function commitPred(c, texto) {
    const meuNum = numeroPorId[c.id];
    const ids = texto.split(",")
      .map(x => parseInt(x.trim(), 10))
      .filter(n => n >= 1 && n <= lista.length && n !== meuNum)
      .map(n => lista[n - 1].id);
    const atual = (c.predecessorasMacro || []).join("|");
    const novo = [...new Set(ids)].join("|");
    if (atual !== novo) onChange({ ...c, predecessorasMacro: novo ? novo.split("|") : [] });
  }

  // ── escala da timeline ──
  const DAY_W = escala.px;
  const hoje = new Date();
  const hoje0 = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  let tStart = null, tEnd = null;
  for (const c of lista) {
    const r = macro.mapa[c.id];
    if (!r || !r.inicio) continue;
    if (!tStart || r.inicio < tStart) tStart = r.inicio;
    if (!tEnd || r.termino > tEnd) tEnd = r.termino;
  }
  if (!tStart) { tStart = hoje0; tEnd = hoje0; }
  if (hoje0 < tStart) tStart = hoje0;
  if (hoje0 > tEnd) tEnd = hoje0;
  tStart = new Date(tStart.getFullYear(), tStart.getMonth(), tStart.getDate() - 3);
  // A linha do tempo cobre pelo menos a tela: afastado em "Ano", a obra de 3 meses não fica num toco.
  const totalDays = Math.max(21, Math.ceil((tEnd - tStart) / CR_DAY_MS) + 5, Math.ceil(escala.janela.largura / DAY_W) + 1);
  const TL_W = totalDays * DAY_W;
  const ROWS_H = lista.length * CR_ROW_H;
  const xHoje = ((hoje0 - tStart) / CR_DAY_MS) * DAY_W;
  const btn = { background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 7, padding: "6px 10px", fontWeight: 700, fontSize: 12, cursor: "pointer" };

  // Obras ainda sem cronograma — o macro só enxerga o que tem cronograma montado.
  const obrasComCrono = new Set(cronogramas.map(c => c.obraId).filter(Boolean));
  const obrasSemCrono = obras.filter(o => o.status !== "Concluído" && !obrasComCrono.has(o.id));

  return (
    <div style={{ padding: "20px 24px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: BRAND, margin: 0 }}>Cronograma</h2>
        <span style={{ fontSize: 12, color: "#94a3b8" }}>visão macro — obra × obra. Clique na linha para abrir o cronograma da obra.</span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
          <ControleZoom escala={escala} onHoje={() => escala.irPara((hoje0 - tStart) / CR_DAY_MS)} />
          <button onClick={() => setCriando(v => !v)} style={{ background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 8, padding: "8px 16px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>+ Novo cronograma</button>
        </div>
      </div>

      {criando && (
        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 18, marginBottom: 18, display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 4 }}>Título</div>
            <input value={titulo} onChange={e => { setTitulo(e.target.value); setAviso(""); }} autoFocus
              placeholder={tituloPadrao ? `${tituloPadrao} (opcional)` : "Ex: Ampliação GRIII"}
              onKeyDown={e => { if (e.key === "Enter") criar(); }}
              style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 12px", fontSize: 14, boxSizing: "border-box" }} />
          </div>
          <div style={{ minWidth: 220 }}>
            <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 4 }}>Vincular a uma obra (opcional)</div>
            <select value={obraId} onChange={e => { setObraId(e.target.value); setAviso(""); }}
              style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 12px", fontSize: 14, background: "#fff", minWidth: 220 }}>
              <option value="">— Avulso —</option>
              {obras.map(o => <option key={o.id} value={o.id}>#{o.numero} {o.cliente}</option>)}
            </select>
          </div>
          <button onClick={criar} style={{ background: "#10b981", color: "#fff", border: "none", borderRadius: 8, padding: "9px 18px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>Criar</button>
          <button onClick={criarComModelo} disabled={!obraSelecionada}
            title={obraSelecionada ? "Gera automaticamente a árvore Suprimentos / Produção / Instalação a partir dos itens da obra" : "Escolha a obra: o modelo sai dos itens dela"}
            style={{ background: obraSelecionada ? "#0ea5e9" : "#e2e8f0", color: obraSelecionada ? "#fff" : "#94a3b8", border: "none", borderRadius: 8, padding: "9px 18px", fontWeight: 700, fontSize: 13, cursor: obraSelecionada ? "pointer" : "not-allowed" }}>
            Criar com modelo da obra
          </button>
          {aviso && (
            <div style={{ flexBasis: "100%", background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, fontWeight: 600 }}>
              {aviso}
            </div>
          )}
        </div>
      )}

      <Modal open={perguntarVidros} title="Esta obra contém vidros?" onClose={() => setPerguntarVidros(false)}>
        <div style={{ fontSize: 13, color: "#475569", marginBottom: 18 }}>
          Se sim, um grupo "Vidros" será criado dentro de Suprimentos, junto com Metais e Acessórios.
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button onClick={() => confirmarModelo(false)} style={{ background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Não</button>
          <button onClick={() => confirmarModelo(true)} style={{ background: "#0ea5e9", color: "#fff", border: "none", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Sim</button>
        </div>
      </Modal>

      {macro.ciclo.length > 0 && (
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, fontWeight: 600, marginBottom: 12 }}>
          Dependência circular entre obras: {macro.ciclo.map(id => tituloPorId[id] || id).join(" → ")} → … — essas ligações foram ignoradas no cálculo das datas.
        </div>
      )}

      {lista.length === 0
        ? <div style={{ color: "#94a3b8", fontSize: 13, padding: 40, textAlign: "center", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12 }}>Nenhum cronograma ainda.</div>
        : (
        <div ref={escala.ref} style={{ display: "flex", alignItems: "flex-start", overflowX: "auto", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12 }}>
          {/* GRADE */}
          <div style={{ width: GRID_W, minWidth: GRID_W, borderRight: "2px solid #cbd5e1", background: "#fff" }}>
            <div style={{ display: "flex", background: "#1a1a1a", color: "#fff", height: CR_ROW_H * 2, alignItems: "center", fontSize: 11, fontWeight: 700 }}>
              <div style={{ width: COL.id, textAlign: "center" }}>Id</div>
              <div style={{ width: COL.nome, paddingLeft: 6 }}>Obra / Cronograma</div>
              <div style={{ width: COL.dur, textAlign: "center" }}>Duração</div>
              <div style={{ width: COL.pct, textAlign: "center" }}>%</div>
              <div style={{ width: COL.ini, textAlign: "center" }}>Início</div>
              <div style={{ width: COL.term, textAlign: "center" }}>Término</div>
              <div style={{ width: COL.pred, textAlign: "center" }}>Pred.</div>
              <div style={{ width: COL.del }} />
            </div>
            {lista.map((c, i) => {
              const obra = obras.find(o => o.id === c.obraId);
              const r = macro.mapa[c.id] || {};
              const origem = r.origemId ? tituloPorId[r.origemId] : null;
              return (
                <div key={c.id} onClick={() => onAbrir(c.id)} title="Abrir o cronograma desta obra"
                  style={{ display: "flex", alignItems: "center", height: CR_ROW_H, borderBottom: "1px solid #f1f5f9", background: i % 2 ? "#fafafa" : "#fff", fontSize: 12, cursor: "pointer" }}>
                  <div style={{ width: COL.id, textAlign: "center", color: "#94a3b8" }}>{i + 1}</div>
                  <div style={{ width: COL.nome, paddingLeft: 6, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>
                    {obra && atrasoPorObra[obra.id] > 0 && obra.status !== "Concluído" && (
                      <span title="Tarefas atrasadas: no ritmo atual a obra termina depois do planejado"
                        style={{ color: "#dc2626", fontWeight: 800, fontSize: 10.5, marginRight: 4 }}>⏱{atrasoPorObra[obra.id]}d</span>
                    )}
                    <b style={{ color: BRAND }}>{c.titulo}</b>
                    <span style={{ color: "#94a3b8", fontSize: 11 }}> · {obra ? `#${obra.numero} ${obra.cliente}` : "Avulso"}</span>
                  </div>
                  <div style={{ width: COL.dur, textAlign: "center", color: "#64748b", fontWeight: 600 }}>{textoDias(r.durDias)}</div>
                  <div style={{ width: COL.pct, textAlign: "center", fontWeight: 700 }}>{r.percent ?? 0}%</div>
                  <div style={{ width: COL.ini, textAlign: "center", fontSize: 11, color: origem ? "#0d9488" : "#1e293b" }}
                    title={origem ? `Início herdado de ${origem}` : ""}>
                    {origem && "⛓ "}{fmtDataHora(r.inicio)}
                  </div>
                  <div style={{ width: COL.term, textAlign: "center", fontSize: 11, color: "#64748b" }}>{fmtDataHora(r.termino)}</div>
                  <div style={{ width: COL.pred, textAlign: "center" }}>
                    <PredInput valor={(c.predecessorasMacro || []).map(id => numeroPorId[id]).filter(Boolean).join(",")}
                      titulo="Números das linhas que precisam terminar antes desta obra começar (ex: 1,3)"
                      onCommit={txt => commitPred(c, txt)} />
                  </div>
                  <div style={{ width: COL.del, textAlign: "center" }}>
                    <button onClick={e => { e.stopPropagation(); setExcluirId(c.id); }}
                      title="Excluir este cronograma (pede senha)" style={{ border: "none", background: "transparent", cursor: "pointer", color: "#94a3b8", fontSize: 14, padding: "2px 4px" }}>🗑</button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* GANTT MACRO */}
          <div style={{ position: "relative", minWidth: TL_W, width: TL_W }}>
            <CabecalhoTempo tStart={tStart} px={DAY_W} largura={TL_W} janela={escala.janela} altura={CR_ROW_H * 2} cfg={CONFIG_PADRAO} />
            <div style={{ position: "relative" }}>
              <FundoTempo tStart={tStart} px={DAY_W} largura={TL_W} altura={ROWS_H} janela={escala.janela} cfg={CONFIG_PADRAO} />
              {/* hoje */}
              <div style={{ position: "absolute", left: xHoje, top: 0, height: ROWS_H, width: 1, background: "#dc2626", zIndex: 2 }} title="Hoje" />
              {/* setas de dependência entre obras */}
              <svg style={{ position: "absolute", top: 0, left: 0, width: TL_W, height: ROWS_H, pointerEvents: "none" }}>
                {lista.map((c, i) => (c.predecessorasMacro || []).map(pid => {
                  const pi = numeroPorId[pid] - 1;
                  const ps = macro.mapa[pid], ss = macro.mapa[c.id];
                  if (pi === undefined || pi < 0 || !ps || !ps.termino || !ss || !ss.inicio) return null;
                  const x1 = ((ps.termino - tStart) / CR_DAY_MS) * DAY_W;
                  const y1 = pi * CR_ROW_H + CR_ROW_H / 2;
                  const x2 = ((ss.inicio - tStart) / CR_DAY_MS) * DAY_W;
                  const y2 = i * CR_ROW_H + CR_ROW_H / 2;
                  const mx = x1 + 5;
                  return <polyline key={pid + "-" + c.id} points={`${x1},${y1} ${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke="#94a3b8" strokeWidth="1" markerEnd="url(#arrM)" />;
                }))}
                <defs><marker id="arrM" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#94a3b8" /></marker></defs>
              </svg>
              {/* barras */}
              {lista.map((c, i) => {
                const r = macro.mapa[c.id];
                if (!r || !r.inicio) return null;
                const obra = obras.find(o => o.id === c.obraId);
                const cor = obra?.status === "Atrasado" ? ["#fecaca", "#dc2626"]
                  : obra?.status === "Concluído" ? ["#bbf7d0", "#16a34a"]
                  : ["#5eead4", "#0d9488"];
                const x = ((r.inicio - tStart) / CR_DAY_MS) * DAY_W;
                const w = Math.max(((r.termino - r.inicio) / CR_DAY_MS) * DAY_W, 3);
                return (
                  <div key={c.id} onClick={() => onAbrir(c.id)}
                    title={`${c.titulo}\n${fmtDataHora(r.inicio)} → ${fmtDataHora(r.termino)}\n${textoDias(r.durDias)} · ${r.percent}% concluído`}
                    style={{ position: "absolute", left: x, top: i * CR_ROW_H + CR_ROW_H / 2 - 6, width: w, height: 12, background: cor[0], border: `1px solid ${cor[1]}`, borderRadius: 2, overflow: "hidden", cursor: "pointer", zIndex: 3 }}>
                    <div style={{ position: "absolute", left: 0, top: 0, height: "100%", width: `${r.percent}%`, background: cor[1] }} />
                  </div>
                );
              })}
              {lista.map((c, i) => (
                <div key={c.id} style={{ position: "absolute", left: 0, top: i * CR_ROW_H, width: TL_W, height: CR_ROW_H, borderBottom: "1px solid #f1f5f9", boxSizing: "border-box", pointerEvents: "none" }} />
              ))}
              <div style={{ height: ROWS_H }} />
            </div>
          </div>
        </div>
      )}

      {obrasSemCrono.length > 0 && (
        <div style={{ marginTop: 16, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 12, color: "#64748b", fontWeight: 700, marginBottom: 8 }}>
            Obras em andamento ainda sem cronograma ({obrasSemCrono.length}) — elas não entram no macro:
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {obrasSemCrono.map(o => (
              <button key={o.id} onClick={() => { setCriando(true); setObraId(o.id); setAviso(""); }}
                title="Criar cronograma para esta obra"
                style={{ background: "#f8fafc", color: "#334155", border: "1px dashed #cbd5e1", borderRadius: 7, padding: "6px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                + #{o.numero} {o.cliente}
              </button>
            ))}
          </div>
        </div>
      )}
      {excluirId && (() => {
        const cr = cronogramas.find(x => x.id === excluirId);
        return <ExcluirCronograma cronograma={cr} obra={cr?.obraId ? obras.find(o => o.id === cr.obraId) : null}
          onConfirmar={onExcluir} onFechar={() => setExcluirId(null)} />;
      })()}
    </div>
  );
}

// Excluir cronograma pede senha. Só o SHA-256 fica no código (o repositório é público) — é tranca
// visual, como a do Sigilo e a das Configurações, não segurança.
const HASH_SENHA_CRONOGRAMA = "dcedd50f0ea6e9d51ec51f4b7a84bea5568674c83213b6e2af442f0c3d47188d";
async function sha256Hex(texto) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// `onConfirmar` é async: a tela só fecha depois que o banco apagou; erro fica no próprio popup.
function ExcluirCronograma({ cronograma, obra, onConfirmar, onFechar }) {
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [gravando, setGravando] = useState(false);
  if (!cronograma) return null;
  async function confirmar() {
    if (await sha256Hex(senha) !== HASH_SENHA_CRONOGRAMA) { setErro("Senha incorreta."); return; }
    setGravando(true); setErro("");
    try { await onConfirmar(cronograma.id); onFechar(); }
    catch (e) { setErro("Não foi possível excluir: " + (e.message || String(e))); setGravando(false); }
  }
  const nTarefas = (cronograma.tasks || []).length;
  return (
    <Modal open title="Excluir cronograma" onClose={gravando ? undefined : onFechar} width={440}>
      <div style={{ fontSize: 13, fontWeight: 700, color: "#1e293b", marginBottom: 6 }}>
        {cronograma.titulo}{obra ? ` · Obra #${obra.numero} — ${obra.cliente}` : ""}
      </div>
      <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.5, marginBottom: 14 }}>
        As {nTarefas} tarefa(s) e as datas planejadas somem, e os dias que o cronograma punha no Calendário saem junto.
        Diários, serviços lançados à mão no Calendário e a obra continuam. <b>Não dá para desfazer.</b>
      </div>
      <label style={{ fontSize: 12, color: "#64748b", display: "block", marginBottom: 4 }}>Senha</label>
      <input type="password" value={senha} autoFocus onChange={e => { setSenha(e.target.value); setErro(""); }}
        onKeyDown={e => { if (e.key === "Enter" && !gravando) confirmar(); }}
        style={{ width: "100%", boxSizing: "border-box", border: "1px solid #cbd5e1", borderRadius: 6, padding: "7px 10px", fontSize: 13, marginBottom: 10 }} />
      {erro && <div style={{ color: "#dc2626", fontSize: 12.5, marginBottom: 10 }}>{erro}</div>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button onClick={onFechar} disabled={gravando}
          style={{ background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Cancelar</button>
        <button onClick={confirmar} disabled={gravando || !senha}
          style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: gravando || !senha ? "default" : "pointer", opacity: gravando || !senha ? 0.6 : 1 }}>
          {gravando ? "Excluindo…" : "🗑 Excluir cronograma"}
        </button>
      </div>
    </Modal>
  );
}

// `embutido`: dentro da tela da obra — o Ctrl+Z só vale com o foco no próprio cronograma (lá há
// outros campos na tela) e a altura da grade fica limitada, com rolagem.
// `conflitos`: { [taskId]: texto } das tarefas cuja equipe está em outra obra no mesmo dia.
// `onExcluir(id)`: async, apaga o cronograma no banco (o botão pede a senha antes).
function CronogramaEditor({ cronograma, onChange, obras, equipes = [], dirty, onSalvarAgora, dataBaseEfetiva, origemInicio, onImprimir, embutido = false, conflitos = {}, onAbrirGeral, onExcluir }) {
  const raiz = useRef(null);
  const [c, setC] = useState(cronograma);
  const [sel, setSel] = useState(null);
  const [percentAlvo, setPercentAlvo] = useState(null); // id do resumo cujo % está sendo definido
  const [percentValor, setPercentValor] = useState("0");
  const [expandidoId, setExpandidoId] = useState(null); // id da task-item com detalhes abertos
  const [comentarioDraft, setComentarioDraft] = useState("");
  const [excluindo, setExcluindo] = useState(false);
  const undoStack = useRef([]); // snapshots de `c` para Ctrl+Z (~20 níveis)
  const lastGroup = useRef({ key: null, time: 0 });
  const GROUP_MS = 800; // edições seguidas no mesmo campo viram 1 undo só

  useEffect(() => { setC(cronograma); }, [cronograma]);
  useEffect(() => {
    if (expandidoId == null) { setComentarioDraft(""); return; }
    setComentarioDraft(c.tasks.find(t => t.id === expandidoId)?.comentario || "");
  }, [expandidoId]);

  // groupKey (opcional): edições seguidas com a mesma chave dentro de GROUP_MS não empilham undo extra.
  const update = (next, groupKey) => {
    const now = Date.now();
    const sameGroup = groupKey && lastGroup.current.key === groupKey && (now - lastGroup.current.time) < GROUP_MS;
    if (!sameGroup) {
      undoStack.current.push(c);
      if (undoStack.current.length > 20) undoStack.current.shift();
    }
    lastGroup.current = { key: groupKey || null, time: now };
    setC(next);
    onChange(next);
  };

  useEffect(() => {
    function onKeyDown(e) {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "z" || e.key === "Z")) {
        if (embutido && !raiz.current?.contains(e.target)) return;
        e.preventDefault();
        const prev = undoStack.current.pop();
        if (prev) { lastGroup.current = { key: null, time: 0 }; setC(prev); onChange(prev); }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onChange, embutido]);

  const COL = { id: 34, nome: 240, dur: 116, pct: 60, ini: 232, term: 118, pred: 78, eq: 128, sit: 86 };
  const GRID_W = Object.values(COL).reduce((a, b) => a + b, 0);
  const escala = useEscalaTempo({ chave: "crono.zoom.micro", padrao: 26, offsetX: GRID_W });
  const DAY_W = escala.px;
  // Quando o macro amarra esta obra a outra, o início herdado vence a dataBase própria — nada é
  // gravado aqui: a verdade continua sendo a predecessora do macro, então as duas telas batem.
  const cfg = normConfig(dataBaseEfetiva ? { ...c.config, dataBase: dataBaseEfetiva } : c.config);
  const sched = agendar(c.tasks, cfg);
  const agora = new Date();
  const equipesEscolha = equipes.filter(e => !e.arquivada);
  const equipePorId = Object.fromEntries(equipes.map(e => [e.id, e]));
  // Situação de cada folha, calculada uma vez: a coluna Situação e a cor da barra leem daqui.
  const situacao = {};
  const anuladas = new Set(c.tasks.filter(naoSeAplica).map(t => t.id));
  for (const t of c.tasks) {
    const sc = sched[t.id];
    if (sc && !sc.isSummary && !anuladas.has(t.id)) situacao[t.id] = situacaoTarefa(t.percent, sc.inicio, sc.termino, agora, cfg);
  }

  // faixa da timeline
  let tStart = null, tEnd = null;
  for (const t of c.tasks) {
    const s = sched[t.id]; if (!s) continue;
    if (!tStart || s.inicio < tStart) tStart = s.inicio;
    if (!tEnd || s.termino > tEnd) tEnd = s.termino;
  }
  if (!tStart) { tStart = new Date(); tEnd = new Date(); }
  tStart = new Date(tStart.getFullYear(), tStart.getMonth(), tStart.getDate());       // 00:00 do dia
  tStart = new Date(tStart.getTime() - 2 * CR_DAY_MS);
  const totalDays = Math.max(14, Math.ceil((tEnd - tStart) / CR_DAY_MS) + 4, Math.ceil(escala.janela.largura / DAY_W) + 1);
  const TL_W = totalDays * DAY_W;
  const xAgora = ((agora - tStart) / CR_DAY_MS) * DAY_W;

  // ── edições ──
  const setTasks = (tasks, groupKey) => update({ ...c, tasks }, groupKey);
  const updTask = (id, patch, groupKey) => setTasks(c.tasks.map(t => t.id === id ? { ...t, ...patch } : t), groupKey ? `${id}:${groupKey}` : undefined);
  const selIdx = c.tasks.findIndex(t => t.id === sel);

  function addTarefa() {
    const idx = selIdx >= 0 ? selIdx : c.tasks.length - 1;
    const nivel = idx >= 0 ? c.tasks[idx].nivel : 0;
    const novoId = Math.max(0, ...c.tasks.map(t => t.id)) + 1;
    const nova = { id: novoId, nivel, nome: "Nova tarefa", durValor: 1, durUnid: "dias", percent: 0, predecessoras: [], inicioManual: "" };
    const arr = [...c.tasks];
    arr.splice(idx + 1, 0, nova);
    setTasks(arr);
    setSel(novoId);
  }
  function indent(dir) {
    if (selIdx < 1) return; // primeira tarefa não indenta
    const t = c.tasks[selIdx];
    const max = c.tasks[selIdx - 1].nivel + 1;
    const nivel = Math.min(Math.max(0, t.nivel + dir), max);
    updTask(t.id, { nivel });
  }
  function mover(dir) {
    const j = selIdx + dir;
    if (selIdx < 0 || j < 0 || j >= c.tasks.length) return;
    const arr = [...c.tasks];
    [arr[selIdx], arr[j]] = [arr[j], arr[selIdx]];
    setTasks(arr);
  }
  function excluir() {
    if (selIdx < 0 || c.tasks.length <= 1) return;
    setTasks(renumerarIds(c.tasks.filter((_, i) => i !== selIdx)));
    setSel(null);
  }
  // Duplica a linha selecionada com tudo que está dentro dela (Produção → Instalação). A cópia entra
  // logo abaixo do bloco, começa quando a original termina e nasce zerada: sem %, sem 📌 e sem
  // `etapa` (senão aprovar o diário da cópia marcaria a etapa da original no item).
  function duplicar() {
    if (selIdx < 0) return;
    const bloco = [selIdx, ...descendentesDe(c.tasks, selIdx)];
    let prox = Math.max(0, ...c.tasks.map(t => t.id)) + 1;
    const novoId = {};
    for (const i of bloco) novoId[c.tasks[i].id] = prox++;
    const copias = bloco.map((i, k) => {
      const t = c.tasks[i];
      const preds = k === 0
        ? [{ id: t.id, tipo: "TI" }]
        : normPredecessoras(t.predecessoras).map(p => novoId[p.id] ? { id: novoId[p.id], tipo: p.tipo } : p);
      const { etapa, ...resto } = t;
      return {
        ...resto, id: novoId[t.id], nome: k === 0 ? `${t.nome} (cópia)` : t.nome,
        percent: 0, inicioFixo: false, inicioManual: "", colapsada: false, predecessoras: preds,
      };
    });
    const arr = [...c.tasks];
    arr.splice(bloco[bloco.length - 1] + 1, 0, ...copias);
    setTasks(arr);
    setSel(copias[0].id);
  }
  // "Não se aplica" vale para a linha e tudo que está dentro dela: anular o grupo Suprimentos anula
  // Metais, Acessórios e Vidros. A linha continua na grade, riscada, e volta como estava ao reativar.
  function alternarNaoSeAplica() {
    if (selIdx < 0) return;
    const novo = !naoSeAplica(c.tasks[selIdx]);
    const alvo = new Set([selIdx, ...descendentesDe(c.tasks, selIdx)]);
    setTasks(c.tasks.map((t, i) => alvo.has(i) ? { ...t, naoSeAplica: novo } : t));
  }
  // Percentual do resumo é derivado (média ponderada pelas horas das folhas), então "definir 50%
  // no grupo" só existe como escrita nas folhas — distribuídas por peso, na ordem da lista.
  function previaPercent(taskId, alvo) {
    const idx = c.tasks.findIndex(t => t.id === taskId);
    if (idx < 0) return { idx: -1, mapa: {} };
    return { idx, mapa: distribuirPercent(c.tasks, idx, alvo, cfg) };
  }
  function aplicarPercentGrupo(taskId, alvo) {
    const { idx, mapa } = previaPercent(taskId, alvo);
    if (idx < 0) return;
    setTasks(c.tasks.map((t, i) => mapa[i] !== undefined ? { ...t, percent: mapa[i] } : t));
    setPercentAlvo(null);
  }
  function abrirPercent(t, atual) {
    setPercentAlvo(t.id);
    setPercentValor(String(atual ?? 0));
  }

  // 📌 alterna só o modo: a data digitada fica guardada em `inicioManual`, então desligar volta ao
  // calculado e religar volta à última data manual. Sem data guardada, fixa o início calculado.
  function alternarFixo(t, sc) {
    if (inicioEstaFixo(t)) updTask(t.id, { inicioFixo: false });
    else updTask(t.id, { inicioFixo: true, inicioManual: t.inicioManual || toLocalISO(sc.inicio) });
  }

  // Data base sem hora (cronogramas antigos) é lida como início do expediente.
  const comHora = s => !s ? "" : s.includes("T") ? s : `${s}T${cfg.expediente[0]}`;

  const inp = { border: "1px solid #e2e8f0", borderRadius: 5, padding: "2px 5px", fontSize: 12, boxSizing: "border-box" };
  const btn = { background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 7, padding: "6px 10px", fontWeight: 700, fontSize: 12, cursor: "pointer" };
  const obraVinculada = c.obraId ? obras.find(o => o.id === c.obraId) : null;

  // Linhas visíveis (respeitando pais colapsados) — grade e Gantt usam a mesma ordem/índice, para não desalinhar.
  const visIdxs = indicesVisiveis(c.tasks);
  const visIndexById = {};
  visIdxs.forEach((origI, visI) => { visIndexById[c.tasks[origI].id] = visI; });
  const ROWS_H = visIdxs.length * CR_ROW_H;

  return (
    <div ref={raiz} style={{ fontFamily: "'Segoe UI', sans-serif", color: "#1e293b" }}>
      {/* Toolbar */}
      <div style={{ background: "#fff", borderBottom: "1px solid #e2e8f0", padding: "10px 16px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <input value={c.titulo} onChange={e => update({ ...c, titulo: e.target.value }, "titulo")}
          style={{ fontWeight: 800, fontSize: 15, color: BRAND, border: "1px solid transparent", borderRadius: 6, padding: "4px 8px", minWidth: 220 }}
          onFocus={e => e.target.style.border = "1px solid #e2e8f0"} onBlur={e => e.target.style.border = "1px solid transparent"} />
        {obraVinculada && <span style={{ fontSize: 12, color: "#64748b" }}>· Obra #{obraVinculada.numero} — {obraVinculada.cliente}</span>}
        {origemInicio && (
          <span title={`No macro esta obra só começa depois de "${origemInicio}". Tarefas com início fixado (📌) não se deslocam.`}
            style={{ fontSize: 11.5, fontWeight: 700, color: "#0f766e", background: "#ccfbf1", border: "1px solid #99f6e4", borderRadius: 999, padding: "3px 10px" }}>
            ⛓ Início herdado de {origemInicio}
          </span>
        )}
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "#64748b", border: "1px solid #e2e8f0", borderRadius: 7, padding: "2px 6px", background: origemInicio ? "#f8fafc" : "#fff" }}>
          Início do projeto
          <InputDataHora valor={comHora(origemInicio ? dataBaseEfetiva : c.config?.dataBase)}
            disabled={!!origemInicio} cor={origemInicio ? "#94a3b8" : "#1e293b"} horaPadrao={cfg.expediente[0]}
            title={origemInicio
              ? `Definido pelo macro: começa depois de "${origemInicio}". Remova a predecessora no macro para editar.`
              : "Data de partida das tarefas automáticas (as fixadas com 📌 não se movem)"}
            onChange={v => update({ ...c, config: { ...(c.config || {}), dataBase: v } }, "dataBase")} />
        </span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}>
          {onAbrirGeral && <button onClick={() => onAbrirGeral(c.id)} style={btn} title="Abrir este cronograma em tela cheia, no Cronograma geral">⤢ Tela cheia</button>}
          <button onClick={() => onImprimir && onImprimir(c.id)} style={btn} title="Gerar o cronograma para imprimir ou salvar em PDF">🖨️ Imprimir</button>
          <button onClick={addTarefa} style={btn}>+ Tarefa</button>
          <button onClick={() => indent(1)} style={btn} title="Indentar">→</button>
          <button onClick={() => indent(-1)} style={btn} title="Desindentar">←</button>
          <button onClick={() => mover(-1)} style={btn} title="Mover para cima">↑</button>
          <button onClick={() => mover(1)} style={btn} title="Mover para baixo">↓</button>
          <button onClick={duplicar} disabled={selIdx < 0} style={{ ...btn, opacity: selIdx < 0 ? 0.5 : 1 }}
            title="Duplica a linha selecionada e tudo que está dentro dela, logo abaixo — a cópia começa quando a original termina">⧉ Duplicar</button>
          <button onClick={alternarNaoSeAplica} disabled={selIdx < 0} style={{ ...btn, opacity: selIdx < 0 ? 0.5 : 1 }}
            title="Marca a linha selecionada (e o que está dentro dela) como não se aplica nesta obra: fica riscada, sem duração, e não segura as próximas">
            {selIdx >= 0 && naoSeAplica(c.tasks[selIdx]) ? "↺ Reativar" : "⊘ Não se aplica"}
          </button>
          <button onClick={excluir} style={{ ...btn, color: "#dc2626", borderColor: "#fecaca" }} title="Excluir a tarefa selecionada">🗑</button>
          <ControleZoom escala={escala} onHoje={() => escala.irPara((agora - tStart) / CR_DAY_MS)} />
          <button onClick={() => onSalvarAgora && onSalvarAgora(c)} disabled={!dirty}
            title={dirty ? "Há alterações não salvas — clique para salvar agora" : "Tudo salvo"}
            style={{ ...btn, background: dirty ? "#10b981" : "#fff", color: dirty ? "#fff" : "#94a3b8", borderColor: dirty ? "#10b981" : "#e2e8f0", cursor: dirty ? "pointer" : "default" }}>
            {dirty ? "💾 Salvar" : "✓ Salvo"}
          </button>
          {onExcluir && (
            <button onClick={() => setExcluindo(true)} style={{ ...btn, color: "#dc2626", borderColor: "#fecaca" }}
              title="Apagar este cronograma inteiro (pede senha)">🗑 Excluir cronograma</button>
          )}
        </div>
      </div>
      {excluindo && <ExcluirCronograma cronograma={c} obra={obraVinculada} onConfirmar={onExcluir} onFechar={() => setExcluindo(false)} />}

      {/* Split: grade + gantt */}
      <div ref={escala.ref} style={{ display: "flex", alignItems: "flex-start", overflowX: "auto", ...(embutido ? { maxHeight: "70vh", overflowY: "auto" } : {}) }}>
        {/* GRADE */}
        <div style={{ width: GRID_W, minWidth: GRID_W, borderRight: "2px solid #cbd5e1", background: "#fff", position: "relative" }}>
          {/* header grade */}
          <div style={{ display: "flex", background: "#1a1a1a", color: "#fff", height: CR_ROW_H * 2, alignItems: "center", fontSize: 11, fontWeight: 700 }}>
            <div style={{ width: COL.id, textAlign: "center" }}>Id</div>
            <div style={{ width: COL.nome, paddingLeft: 6 }}>Nome da tarefa</div>
            <div style={{ width: COL.dur, textAlign: "center" }}>Duração</div>
            <div style={{ width: COL.pct, textAlign: "center" }}>%</div>
            <div style={{ width: COL.ini, textAlign: "center" }}>Início</div>
            <div style={{ width: COL.term, textAlign: "center" }}>Término</div>
            <div style={{ width: COL.pred, textAlign: "center" }}>Pred.</div>
            <div style={{ width: COL.eq, textAlign: "center" }} title="Equipe que executa — os dias da tarefa aparecem no Calendário">Equipe</div>
            <div style={{ width: COL.sit, textAlign: "center" }} title="Planejado × realizado: compara o % com o que já devia estar pronto hoje">Situação</div>
          </div>
          {/* linhas */}
          {visIdxs.map((origI, i) => {
            const t = c.tasks[origI];
            const sc = sched[t.id] || {};
            const selRow = sel === t.id;
            const cor = t.nivel === 0 ? "#dc2626" : sc.isSummary ? BRAND : "#1e293b";
            const anulada = anuladas.has(t.id);
            const traco = <span style={{ color: "#cbd5e1" }}>—</span>;
            return (
              <div key={t.id} onClick={() => setSel(t.id)}
                style={{ display: "flex", alignItems: "center", height: CR_ROW_H, borderBottom: "1px solid #f1f5f9", background: selRow ? "#eff6ff" : (i % 2 ? "#fafafa" : "#fff"), fontSize: 12, cursor: "pointer" }}>
                <div style={{ width: COL.id, textAlign: "center", color: "#94a3b8" }}>{t.id}</div>
                <div style={{ width: COL.nome, paddingLeft: 6 + t.nivel * 14, overflow: "hidden", display: "flex", alignItems: "center" }}>
                  {sc.isSummary && (
                    <button onClick={e => { e.stopPropagation(); updTask(t.id, { colapsada: !t.colapsada }); }}
                      title={t.colapsada ? "Expandir" : "Colapsar"} style={{ flexShrink: 0, border: "none", background: "transparent", cursor: "pointer", color: "#64748b", fontSize: 11, padding: "0 4px 0 0", width: 14 }}>
                      {t.colapsada ? "▸" : "▾"}
                    </button>
                  )}
                  <input value={t.nome} onChange={e => updTask(t.id, { nome: e.target.value }, "nome")} onClick={e => e.stopPropagation()}
                    style={{ ...inp, border: "1px solid transparent", background: "transparent", width: "100%", fontWeight: (sc.isSummary || t.nivel === 0) ? 700 : 400, color: anulada ? "#94a3b8" : cor, textDecoration: anulada ? "line-through" : "none" }} />
                  {t.descricaoCompleta && (
                    <button onClick={e => { e.stopPropagation(); setExpandidoId(id => id === t.id ? null : t.id); }}
                      title="Ver detalhes e comentário" style={{ flexShrink: 0, border: "none", background: "transparent", cursor: "pointer", color: expandidoId === t.id ? BRAND : "#94a3b8", fontSize: 12, padding: "0 4px" }}>
                      {expandidoId === t.id ? "▾" : "▸"}
                    </button>
                  )}
                </div>
                <div style={{ width: COL.dur, textAlign: "center" }}>
                  {sc.isSummary
                    ? <span style={{ color: "#64748b", fontWeight: 600 }}>{textoDuracao(t, sc)}</span>
                    : anulada ? traco
                    : <span onClick={e => e.stopPropagation()} style={{ display: "inline-flex", gap: 3 }}>
                        <input type="number" min={0} max={999} step="0.5" value={t.durValor} onChange={e => updTask(t.id, { durValor: clampDuracao(e.target.value) }, "durValor")} style={{ ...inp, width: 58, textAlign: "right" }} />
                        <select value={t.durUnid} onChange={e => updTask(t.id, { durUnid: e.target.value })} style={{ ...inp, width: 56, paddingRight: 2 }}>
                          <option value="dias">dias</option><option value="hrs">hrs</option>
                        </select>
                      </span>}
                </div>
                <div style={{ width: COL.pct, textAlign: "center" }}>
                  {sc.isSummary ? <b onClick={e => { e.stopPropagation(); abrirPercent(t, sc.percent); }} style={{ cursor: "pointer", textDecoration: "underline dotted #cbd5e1" }} title="Definir o percentual deste grupo">{sc.percent}%</b>
                    : anulada ? traco
                    : <InputPercent valor={t.percent} onClick={e => e.stopPropagation()} onChange={v => updTask(t.id, { percent: v }, "percent")} style={{ ...inp, width: 54, textAlign: "center" }} />}
                </div>
                <div style={{ width: COL.ini, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11 }}>
                  {sc.isSummary
                    ? <span style={{ color: "#64748b" }}>{fmtDataHora(sc.inicio)}</span>
                    : anulada ? traco
                    : (() => {
                        const fixo = inicioEstaFixo(t);
                        // O motor empurra para o próximo instante útil: se o digitado caiu num sábado ou
                        // fora do expediente, avisa quando a tarefa começa de fato.
                        const empurrado = fixo && sc.inicio && t.inicioManual && toLocalISO(sc.inicio) !== t.inicioManual;
                        return (
                          <>
                            <button onClick={e => { e.stopPropagation(); alternarFixo(t, sc); }}
                              title={fixo ? "Data fixada à mão — clique para voltar ao automático" : "Automático (pelas predecessoras) — clique para fixar a data"}
                              style={{ flexShrink: 0, width: 20, height: 20, border: "1px solid " + (fixo ? "#f59e0b" : "#e2e8f0"), background: fixo ? "#fef3c7" : "transparent", borderRadius: 5, cursor: "pointer", fontSize: 10, padding: 0, filter: fixo ? "none" : "grayscale(1)", opacity: fixo ? 1 : 0.55 }}>📌</button>
                            <InputDataHora valor={fixo ? t.inicioManual : toLocalISO(sc.inicio)} cor={fixo ? "#1e293b" : "#64748b"}
                              horaPadrao={cfg.expediente[0]}
                              onChange={v => updTask(t.id, { inicioManual: v, inicioFixo: true }, "inicioManual")} />
                            {empurrado && <span title={`Fora do expediente — começa de fato em ${fmtDataHora(sc.inicio)}`} style={{ color: "#d97706", fontSize: 12, cursor: "help" }}>⚠</span>}
                          </>
                        );
                      })()}
                </div>
                <div style={{ width: COL.term, textAlign: "center", fontSize: 11, color: "#64748b" }}>{anulada && !sc.isSummary ? traco : fmtDataHora(sc.termino)}</div>
                <div style={{ width: COL.pred, textAlign: "center" }}>
                  <PredInput valor={textoPredecessoras(t.predecessoras)} width={70}
                    titulo={"4 = começa quando a 4 termina\n4II = começa junto com a 4\nVárias: 3, 4II"}
                    onCommit={txt => {
                      const nova = parsePredecessoras(txt, t.id);
                      if (textoPredecessoras(nova) !== textoPredecessoras(t.predecessoras)) updTask(t.id, { predecessoras: nova });
                    }} />
                </div>
                <div style={{ width: COL.eq, display: "flex", alignItems: "center", justifyContent: "center", gap: 2 }}>
                  {!sc.isSummary && !anulada && (
                    <select value={t.equipeId || ""} onClick={e => e.stopPropagation()}
                      onChange={e => updTask(t.id, { equipeId: e.target.value || null })}
                      title="Os dias desta tarefa entram no Calendário para esta equipe"
                      style={{ ...inp, width: conflitos[t.id] ? 102 : 118, color: t.equipeId ? "#1e293b" : "#94a3b8" }}>
                      <option value="">—</option>
                      {equipesEscolha.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
                      {t.equipeId && !equipesEscolha.some(e => e.id === t.equipeId) && (
                        <option value={t.equipeId}>{equipes.find(e => e.id === t.equipeId)?.nome || "equipe removida"} (arquivada)</option>
                      )}
                    </select>
                  )}
                  {conflitos[t.id] && <span title={conflitos[t.id]} style={{ color: "#dc2626", fontSize: 13, cursor: "help" }}>⚠</span>}
                </div>
                <div style={{ width: COL.sit, textAlign: "center" }}>
                  {(() => {
                    if (anulada) return <span title="Esta linha não se aplica nesta obra — selecione e clique em ↺ Reativar para voltar"
                      style={{ fontSize: 10.5, fontWeight: 800, color: "#64748b", background: "#f1f5f9", border: "1px solid #cbd5e1", borderRadius: 999, padding: "1px 7px", whiteSpace: "nowrap" }}>Não se aplica</span>;
                    const k = situacao[t.id];
                    if (!k) return null;
                    const r = SITUACAO_ROTULO[k];
                    const esperado = percentEsperadoEm(sc.inicio, sc.termino, agora, cfg);
                    return <span title={`Devia estar em ${esperado}% hoje · está em ${clampPercent(t.percent)}%`}
                      style={{ fontSize: 10.5, fontWeight: 800, color: r.cor, background: r.cor + "14", border: `1px solid ${r.cor}44`, borderRadius: 999, padding: "1px 7px", whiteSpace: "nowrap" }}>{r.rotulo}</span>;
                  })()}
                </div>
              </div>
            );
          })}

          {/* Painel de detalhes do item (overlay — não desloca a grade nem o Gantt) */}
          {expandidoId !== null && visIndexById[expandidoId] !== undefined && (() => {
            const t = c.tasks.find(x => x.id === expandidoId);
            if (!t) return null;
            return (
              <div onClick={e => e.stopPropagation()} style={{
                position: "absolute", left: 8, right: 8, top: (visIndexById[expandidoId] + 1) * CR_ROW_H + 4, zIndex: 30,
                background: "#fff", border: "1px solid #cbd5e1", borderRadius: 8, boxShadow: "0 6px 20px rgba(0,0,0,0.15)", padding: 12,
              }}>
                <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 4 }}>Descrição completa</div>
                <div style={{ fontSize: 13, color: "#1e293b", marginBottom: 10 }}>{t.descricaoCompleta || "—"}</div>
                <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 4 }}>Comentário</div>
                <textarea value={comentarioDraft} onChange={e => setComentarioDraft(e.target.value)} rows={3}
                  style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 6, padding: 8, fontSize: 13, boxSizing: "border-box", fontFamily: "inherit", resize: "vertical" }} />
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 8 }}>
                  <button onClick={() => setExpandidoId(null)} style={{ background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 7, padding: "6px 12px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Fechar</button>
                  <button onClick={() => { updTask(t.id, { comentario: comentarioDraft }); }} style={{ background: "#10b981", color: "#fff", border: "none", borderRadius: 7, padding: "6px 12px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Salvar comentário</button>
                </div>
              </div>
            );
          })()}
        </div>

        {/* GANTT */}
        <div style={{ position: "relative", minWidth: TL_W, width: TL_W }}>
          {/* header timeline */}
          <CabecalhoTempo tStart={tStart} px={DAY_W} largura={TL_W} janela={escala.janela} altura={CR_ROW_H * 2} cfg={cfg} />
          {/* corpo */}
          <div style={{ position: "relative" }}>
            {/* sombreado: fim de semana e, na escala de hora, fora do expediente */}
            <FundoTempo tStart={tStart} px={DAY_W} largura={TL_W} altura={ROWS_H} janela={escala.janela} cfg={cfg} />
            {xAgora >= 0 && xAgora <= TL_W && <div title="Agora" style={{ position: "absolute", left: xAgora, top: 0, height: ROWS_H, width: 1, background: "#dc2626", zIndex: 2, pointerEvents: "none" }} />}
            {/* setas de dependência */}
            <svg style={{ position: "absolute", top: 0, left: 0, width: TL_W, height: ROWS_H, pointerEvents: "none" }}>
              {visIdxs.map((origI, i) => { const t = c.tasks[origI]; return normPredecessoras(t.predecessoras).map(({ id: pid, tipo }) => {
                const pi = visIndexById[pid];
                const ps = sched[pid], ss = sched[t.id];
                if (pi === undefined || !ps || !ss || anuladas.has(pid) || anuladas.has(t.id)) return null;
                const y1 = pi * CR_ROW_H + CR_ROW_H / 2;
                const x2 = ((ss.inicio - tStart) / CR_DAY_MS) * DAY_W;
                const y2 = i * CR_ROW_H + CR_ROW_H / 2;
                // TI: sai do fim do predecessor. II: sai do início dele e contorna pela esquerda,
                // para a seta chegar ao início do sucessor sem atravessar as barras.
                const x1 = ((tipo === "II" ? ps.inicio : ps.termino) - tStart) / CR_DAY_MS * DAY_W;
                const mx = tipo === "II" ? Math.min(x1, x2) - 8 : x1 + 6;
                return <polyline key={`${pid}${tipo}-${t.id}`} points={`${x1},${y1} ${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke="#94a3b8" strokeWidth="1" markerEnd="url(#arr)" />;
              }); })}
              <defs><marker id="arr" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#94a3b8" /></marker></defs>
            </svg>
            {/* barras */}
            {visIdxs.map((origI, i) => {
              const t = c.tasks[origI];
              const sc = sched[t.id]; if (!sc || anuladas.has(t.id)) return null;
              const x = ((sc.inicio - tStart) / CR_DAY_MS) * DAY_W;
              const w = Math.max(((sc.termino - sc.inicio) / CR_DAY_MS) * DAY_W, 4);
              const y = i * CR_ROW_H;
              if (sc.isSummary) {
                return (
                  <div key={t.id} style={{ position: "absolute", left: x, top: y + CR_ROW_H / 2 - 4, width: w, height: 8 }}>
                    <div style={{ position: "absolute", top: 2, left: 0, right: 0, height: 4, background: "#1a1a1a" }} />
                    <div style={{ position: "absolute", top: 0, left: 0, width: 3, height: 8, background: "#1a1a1a" }} />
                    <div style={{ position: "absolute", top: 0, right: 0, width: 3, height: 8, background: "#1a1a1a" }} />
                  </div>
                );
              }
              const atrasada = situacao[t.id] === "atrasada";
              const cor = atrasada ? ["#fecaca", "#dc2626"] : ["#5eead4", "#0d9488"];
              const eq = t.equipeId ? equipePorId[t.equipeId] : null;
              return (
                <div key={t.id} title={`${t.nome}\n${fmtDataHora(sc.inicio)} → ${fmtDataHora(sc.termino)}${eq ? `\nEquipe: ${eq.nome}` : ""}${atrasada ? "\nAtrasada" : ""}`}
                  style={{ position: "absolute", left: x, top: y + CR_ROW_H / 2 - 6, width: w, height: 12, background: cor[0], border: `1px solid ${cor[1]}`, borderLeft: `${eq ? 4 : 1}px solid ${eq?.cor || cor[1]}`, borderRadius: 2, overflow: "hidden" }}>
                  <div style={{ position: "absolute", left: 0, top: 0, height: "100%", width: `${sc.percent}%`, background: cor[1] }} />
                </div>
              );
            })}
            {/* linhas de grade horizontais */}
            {visIdxs.map((origI, i) => (
              <div key={c.tasks[origI].id} style={{ position: "absolute", left: 0, top: i * CR_ROW_H, width: TL_W, height: CR_ROW_H, borderBottom: "1px solid #f1f5f9", boxSizing: "border-box", pointerEvents: "none" }} />
            ))}
            <div style={{ height: ROWS_H }} />
          </div>
        </div>
      </div>

      <Modal open={percentAlvo !== null} title="Percentual do grupo" onClose={() => setPercentAlvo(null)}>
        {percentAlvo !== null && (() => {
          const grupo = c.tasks.find(t => t.id === percentAlvo);
          const alvo = clampPercent(percentValor);
          const { mapa } = previaPercent(percentAlvo, alvo);
          const afetadas = Object.keys(mapa).map(Number).sort((a, b) => a - b);
          const mostrar = afetadas.slice(0, 8);
          return (
            <>
              <div style={{ fontSize: 13, color: "#475569", marginBottom: 12 }}>
                O percentual de <b>{grupo?.nome}</b> é a média das tarefas dentro dele, ponderada pela duração
                de cada uma. Definir um valor aqui distribui esse total nas tarefas, na ordem da lista:
                as primeiras completam antes de a próxima começar.
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                <InputPercent valor={percentValor} autoFocus
                  onChange={v => setPercentValor(String(v))}
                  onKeyDown={e => { if (e.key === "Enter") aplicarPercentGrupo(percentAlvo, alvo); }}
                  style={{ border: "1px solid #e2e8f0", borderRadius: 7, padding: "7px 10px", fontSize: 15, fontWeight: 700, width: 90, textAlign: "center" }} />
                <span style={{ fontSize: 13, color: "#64748b" }}>% de conclusão · {afetadas.length} tarefa(s) serão sobrescritas</span>
              </div>
              <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", marginBottom: 16, maxHeight: 200, overflowY: "auto" }}>
                {mostrar.map(j => {
                  const t = c.tasks[j];
                  const de = clampPercent(t.percent), para = mapa[j];
                  return (
                    <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, padding: "2px 0" }}>
                      <span style={{ flex: 1, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", color: "#334155" }}>{t.nome}</span>
                      <span style={{ color: "#94a3b8", fontSize: 11 }}>{textoDuracao(t, {})}</span>
                      <span style={{ width: 74, textAlign: "right", color: de === para ? "#94a3b8" : "#0d9488", fontWeight: 700 }}>{de}% → {para}%</span>
                    </div>
                  );
                })}
                {afetadas.length > mostrar.length && (
                  <div style={{ fontSize: 11, color: "#94a3b8", paddingTop: 4 }}>e mais {afetadas.length - mostrar.length} tarefa(s)…</div>
                )}
                {afetadas.length === 0 && <div style={{ fontSize: 12, color: "#94a3b8" }}>Este grupo não tem tarefas dentro dele.</div>}
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
                <button onClick={() => setPercentAlvo(null)} style={{ background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Cancelar</button>
                <button onClick={() => aplicarPercentGrupo(percentAlvo, 0)} style={{ background: "#fff", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Zerar tudo</button>
                <button onClick={() => aplicarPercentGrupo(percentAlvo, alvo)} style={{ background: "#10b981", color: "#fff", border: "none", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Aplicar {alvo}%</button>
              </div>
            </>
          );
        })()}
      </Modal>
    </div>
  );
}

// ─── LOADING / LOGIN ──────────────────────────────────────────────────────────
function CenteredMsg({ children }) {
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f1f5f9", color: "#64748b", fontFamily: "'Segoe UI', sans-serif", fontSize: 15 }}>
      {children}
    </div>
  );
}

function LoginScreen() {
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [busy, setBusy] = useState(false);

  async function entrar(e) {
    e.preventDefault();
    setBusy(true); setErro("");
    try {
      const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000));
      const { error } = await Promise.race([
        supabase.auth.signInWithPassword({ email: emailDoLogin(email), password: senha }),
        timeout,
      ]);
      if (error) { setErro("Usuário ou senha inválidos."); setBusy(false); }
    } catch {
      setErro("Conexão lenta ou indisponível. Tente entrar novamente.");
      setBusy(false);
    }
    // sucesso: onAuthStateChange troca a tela automaticamente
  }

  return (
    <div style={{ minHeight: "100vh", background: "#1a1a1a", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Segoe UI', sans-serif", padding: 20 }}>
      <form onSubmit={entrar} style={{ background: "#fff", borderRadius: 14, padding: "36px 32px", width: 360, maxWidth: "100%", boxShadow: "0 10px 40px rgba(0,0,0,0.35)" }}>
        <img src={logoDark} alt="Centauro Esquadrias" style={{ height: 44, display: "block", margin: "0 auto 8px" }} />
        <div style={{ textAlign: "center", fontSize: 13, color: "#64748b", marginBottom: 24 }}>Sistema de Gestão de Obras</div>

        <label style={{ fontSize: 12, fontWeight: 700, color: "#64748b" }}>Email ou usuário</label>
        <input type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} autoFocus required
          style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", fontSize: 14, margin: "4px 0 14px", boxSizing: "border-box" }} />

        <label style={{ fontSize: 12, fontWeight: 700, color: "#64748b" }}>Senha</label>
        <input type="password" value={senha} onChange={e => setSenha(e.target.value)} required
          style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", fontSize: 14, margin: "4px 0 14px", boxSizing: "border-box" }} />

        {erro && <div style={{ background: "#fee2e2", color: "#dc2626", borderRadius: 8, padding: "8px 12px", fontSize: 13, marginBottom: 14 }}>{erro}</div>}

        <button type="submit" disabled={busy}
          style={{ width: "100%", background: busy ? "#64748b" : "#1a1a1a", color: "#fff", border: "none", borderRadius: 8, padding: "11px", fontWeight: 700, fontSize: 14, cursor: busy ? "wait" : "pointer" }}>
          {busy ? "Entrando..." : "Entrar"}
        </button>
      </form>
    </div>
  );
}

// ─── ROOT APP ─────────────────────────────────────────────────────────────────
export default function App() {
  const [session, setSession] = useState(null);
  const { ocultar: ocultarValores, visivel: valoresVisiveis, pedir: pedirSenha } = useSigilo();
  const [authReady, setAuthReady] = useState(false);
  const [loading, setLoading] = useState(true);
  // `obrasTodas` inclui arquivadas e excluídas; o resto do app só enxerga `obras` (as ativas),
  // filtrado aqui uma vez — assim nenhuma tela precisa saber que existe arquivo.
  const [obrasTodas, setObras] = useState([]);
  const obras = useMemo(() => obrasTodas.filter(obraAtiva), [obrasTodas]);
  const obrasRef = useRef(obrasTodas);
  obrasRef.current = obrasTodas;
  const [equipes, setEquipes] = useState([]);
  const [cronogramas, setCronogramas] = useState([]);
  const [agenda, setAgenda] = useState([]);   // serviços do dia (obra x equipe)
  const agendaRef = useRef([]); agendaRef.current = agenda;
  const [lembretes, setLembretes] = useState([]); // mural fixo ao lado do calendário
  const [orcamentos, setOrcamentos] = useState([]); // orçamentos livres (OrcamentoLivre.jsx)
  const [orcamentosSemTabela, setOrcamentosSemTabela] = useState(false);
  const [diarios, setDiarios] = useState([]);     // diário de obra: um registro por obra por dia
  // Estoque: itens com saldo, sempre relidos do banco depois de gravar (ver Estoque.jsx).
  const [estoqueItens, setEstoqueItens] = useState([]);
  const [estoqueErro, setEstoqueErro] = useState("");
  // QR da etiqueta abre o app em ?item=EST-00012. Lido uma vez só, antes do login, e
  // guardado aqui para sobreviver à tela de login (ela é um early-return deste componente).
  const [itemQR, setItemQR] = useState(() => new URLSearchParams(window.location.search).get("item"));
  // Navegação: a view vive no histórico do navegador (ver rotas.js). F5 reabre a mesma tela,
  // e o voltar do navegador e o "← Voltar" do app andam pela mesma pilha.
  const [view, setView] = useState(() => {
    const st = window.history.state;
    const v = st?.app && st.view ? st.view : hashParaView(window.location.hash);
    if (!st?.app) window.history.replaceState({ app: true, idx: 0, view: v }, "", window.location.pathname + window.location.search + viewParaHash(v));
    return v;
  });
  const [idxHistorico, setIdxHistorico] = useState(() => window.history.state?.idx || 0);
  const viewRef = useRef(view);
  viewRef.current = view;
  const scrollAlvo = useRef(window.history.state?.scrollY ?? null); // posição a restaurar depois do render
  const pularGuarda = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const fileRef = useRef();
  const saveTimers = useRef({});
  // Trava de versão das obras (ver persistObra). Tudo em ref: fora do jsonb e fora do render.
  const versaoObra = useRef({});   // id → updated_at que esta aba leu ou gravou por último
  const filaObra = useRef({});     // id → promise da última gravação daquela obra
  const revObra = useRef({});      // id → nº da última alteração local
  const revSalva = useRef({});     // id → nº da última alteração confirmada pelo banco
  const geracaoObra = useRef({});
  const obraPendente = useRef({}); // id → gravação esperando o debounce (para disparar ao sair)  // id → sobe ao recarregar; gravação velha na fila desiste
  const conflitosRef = useRef(new Set());
  const [conflitos, setConflitos] = useState([]);           // obras em conflito, para a faixa vermelha
  const [atividadeVersao, setAtividadeVersao] = useState(0); // recarrega comentários e anexos da obra aberta
  const [novoContratoAberto, setNovoContratoAberto] = useState(false);
  const [conversao, setConversao] = useState(null);   // { neg, quem }: "Converter em obra" do Comercial
  // Negociações do 💼 Comercial: carga e gravação (trava de versão) moram em Comercial.jsx.
  const comercial = useNegociacoes(session?.user?.id || null, (msg) => showError(msg));
  const temObraPendente = () => Object.keys(revObra.current).some(id => (revObra.current[id] || 0) !== (revSalva.current[id] || 0));
  const [dirtyCronoIds, setDirtyCronoIds] = useState(() => new Set()); // cronogramas com gravação pendente (debounce)
  const [pendingExit, setPendingExit] = useState(null); // ação de navegação adiada até o usuário decidir sobre alterações não salvas

  // Gravação debounced de agenda, lembrete e diário. `pendentes` guarda a gravação que ainda
  // está esperando o timer, para dar para disparar na hora quando a aba some ou fecha — antes,
  // fechar a aba logo depois de digitar perdia o texto.
  const pendentes = useRef({});
  const agendarGravacao = useCallback((id, gravar) => {
    const t = saveTimers.current;
    if (t[id]) clearTimeout(t[id]);
    pendentes.current[id] = gravar;
    t[id] = setTimeout(() => { delete t[id]; delete pendentes.current[id]; gravar(); }, 700);
  }, []);
  const cancelarGravacao = useCallback((id) => {
    const t = saveTimers.current;
    if (t[id]) { clearTimeout(t[id]); delete t[id]; }
    delete pendentes.current[id];
  }, []);
  const gravarPendentesAgora = useCallback(() => {
    for (const [id, gravar] of Object.entries(pendentes.current)) { cancelarGravacao(id); gravar(); }
  }, [cancelarGravacao]);
  useEffect(() => {
    function aoEsconder() { if (document.visibilityState === "hidden") gravarPendentesAgora(); }
    document.addEventListener("visibilitychange", aoEsconder);
    return () => document.removeEventListener("visibilitychange", aoEsconder);
  }, [gravarPendentesAgora]);

  // Avisa antes de fechar a aba/navegador se houver cronograma com gravação pendente
  useEffect(() => {
    // Também obra com alteração que ainda não chegou ao banco (debounce, gravação falhada ou conflito),
    // e agenda/lembrete/diário esperando o debounce (esses são disparados na hora).
    function handler(e) {
      const temPendente = Object.keys(pendentes.current).length > 0;
      if (temPendente) gravarPendentesAgora();
      if (dirtyCronoIds.size > 0 || temObraPendente() || temPendente) { e.preventDefault(); e.returnValue = ""; }
    }
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirtyCronoIds, gravarPendentesAgora]);

  // Sessão de login
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthReady(true); });
    // Ao voltar para a aba, o supabase-js reemite SIGNED_IN/TOKEN_REFRESHED com um objeto de
    // sessão novo. Trocar o estado por ele recarregava tudo e desmontava a tela aberta (o dia do
    // calendário, o registro do diário, o item expandido). Mesmo usuário = mantém o objeto.
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) =>
      setSession(prev => (prev && s && prev.user?.id === s.user?.id) ? prev : s));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Carrega pdf.js via CDN (para importação de PDF no browser). Injeção via DOM puro —
  // um <script> renderizado pelo React (dangerouslySetInnerHTML) não é executado pelo navegador.
  useEffect(() => {
    if (window.pdfjsLib) return;
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"; };
    document.head.appendChild(s);
  }, []);

  // Carrega dados do banco após login. Depende só do id do usuário: renovação de token não
  // recarrega nada.
  const userId = session?.user?.id || null;
  useEffect(() => {
    if (!userId) { setObras([]); setEquipes([]); setCronogramas([]); setAgenda([]); setLembretes([]); setDiarios([]); setOrcamentos([]); return; }
    let cancel = false;
    setLoading(true);
    (async () => {
      try {
        const [obs, eqs, crons, ags, lbs, dis, orcs] = await Promise.all([
          fetchObras(), fetchEquipes(), fetchCronogramas(), fetchAgenda(), fetchLembretes(), fetchDiarios(),
          fetchOrcamentos().then(l => ({ l })).catch(err => ({ l: [], err })),
        ]);
        if (cancel) return;
        versaoObra.current = Object.fromEntries(obs.map(r => [r.obra.id, r.versao]));
        setObras(obs.map(r => normObra(r.obra)).sort((a, b) => {
          const ao = Number.isFinite(a.ordem) ? a.ordem : 1e9 + (Number(a.numero) || 0);
          const bo = Number.isFinite(b.ordem) ? b.ordem : 1e9 + (Number(b.numero) || 0);
          return ao - bo;
        }));
        setEquipes(eqs);
        setCronogramas(crons);
        setAgenda(ags.map(normAgendamento));
        setLembretes(lbs.map(normLembrete));
        setDiarios(dis.map(normDiario));
        setOrcamentos(orcs.l.map(normOrcamento));
        if (orcs.err) showError("Erro ao carregar os orçamentos: " + orcs.err.message);
      } catch (err) {
        console.error(err);
        if (!cancel) showError("Erro ao carregar dados: " + err.message);
      } finally {
        if (!cancel) setLoading(false);
      }
    })();
    return () => { cancel = true; };
  }, [userId]);

  // Carga separada do Promise.all acima: sem a migration_estoque.sql rodada, o resto do
  // app abre normal e só a tela de Estoque mostra o aviso.
  const recarregarEstoque = useCallback(async () => {
    try {
      setEstoqueItens(await fetchEstoqueItens());
      setEstoqueErro("");
    } catch (err) {
      console.warn("fetchEstoqueItens:", err.message);
      setEstoqueErro(err.message);
    }
  }, []);
  useEffect(() => {
    if (!userId) { setEstoqueItens([]); return; }
    recarregarEstoque();
  }, [userId, recarregarEstoque]);

  useEffect(() => {
    if (!session || !itemQR) return;
    // replace (e sem o ?item= na URL): F5 fica na ficha pelo hash, sem reabrir o QR.
    const v = { type: "estoque", tela: { tipo: "item", codigo: itemQR } };
    escreverHistorico("replace", v);
    setView(v);
    setItemQR(null);
  }, [session, itemQR]);

  function showError(msg) {
    setImportError(msg);
    setTimeout(() => setImportError(""), 6000);
  }

  // Grava a obra no banco. Três camadas:
  // - debounce de 700 ms por obra (não vale uma gravação por tecla);
  // - fila por obra: duas gravações da mesma obra nunca voam juntas (a segunda levaria a
  //   versão antiga e daria um falso conflito);
  // - trava de versão: salvarObra só grava se ninguém gravou depois da versão que esta aba leu.
  // Conflito não sobrescreve nada: a obra entra em `conflitos`, a faixa vermelha aparece e ela
  // para de gravar até ser recarregada. Antes era upsert cego e a última gravação vencia.
  const enfileirar = useCallback((id, tarefa) => {
    const p = (filaObra.current[id] || Promise.resolve()).then(tarefa);
    filaObra.current[id] = p.catch(() => {});
    return p;
  }, []);

  const persistObra = useCallback((obra) => {
    const id = obra.id;
    const rev = (revObra.current[id] || 0) + 1;
    revObra.current[id] = rev;
    if (conflitosRef.current.has(id)) return;
    const geracao = geracaoObra.current[id] || 0;
    const t = saveTimers.current;
    if (t[id]) clearTimeout(t[id]);
    const executar = () => {
      delete t[id];
      delete obraPendente.current[id];
      enfileirar(id, async () => {
        if (conflitosRef.current.has(id) || (geracaoObra.current[id] || 0) !== geracao) return;
        try {
          versaoObra.current[id] = await salvarObra(obra, versaoObra.current[id]);
          revSalva.current[id] = Math.max(revSalva.current[id] || 0, rev);
        } catch (err) {
          if (err.conflito) {
            conflitosRef.current.add(id);
            setConflitos([...conflitosRef.current]);
          } else {
            showError("Erro ao salvar a obra — a alteração ainda não está no banco: " + err.message);
          }
        }
      });
    };
    obraPendente.current[id] = executar;
    t[id] = setTimeout(executar, 700);
  }, [enfileirar]);

  // Agenda: o estado muda na hora e a gravação é debounced por serviço (a descrição é digitada,
  // não vale um upsert por tecla). Mesmo padrão de persistObra.
  const handleSaveAgendamento = useCallback((ag0) => {
    // Serviço que veio do cronograma: editar (mover, trocar equipe, descrever) vira uma linha real
    // com a mesma `origem`, e o planejado daquele dia deixa de aparecer. Id fixo: editar de novo
    // regrava a mesma linha.
    const { planejado, ...resto } = ag0;
    const ag = planejado ? { ...resto, id: idAjuste(ag0.origem) } : ag0;
    setAgenda(prev => prev.some(a => a.id === ag.id) ? prev.map(a => a.id === ag.id ? ag : a) : [...prev, ag]);
    agendarGravacao(ag.id, () =>
      upsertAgendamento(ag).catch(err => showError("Erro ao salvar a agenda (rodou a migration_agenda.sql?): " + err.message)));
  }, [agendarGravacao]);

  const planejadosRef = useRef([]);
  const handleDeleteAgendamento = useCallback((id) => {
    // Tirar um dia planejado do calendário não mexe no cronograma: grava o cancelamento daquele dia.
    const real = agendaRef.current.find(a => a.id === id);
    const plan = !real && planejadosRef.current.find(a => a.id === id);
    const alvo = real?.origem ? real : plan;
    if (alvo) {
      const { planejado, ...resto } = alvo;
      handleSaveAgendamento({ ...resto, id: idAjuste(alvo.origem), cancelado: true });
      return;
    }
    cancelarGravacao(id);
    setAgenda(prev => prev.filter(a => a.id !== id));
    dbDeleteAgendamento(id).catch(err => showError("Erro ao remover da agenda: " + err.message));
  }, [cancelarGravacao, handleSaveAgendamento]);

  // Lembretes e diário: mesmo desenho da agenda — estado muda na hora, gravação
  // debounced por id (texto e observações são digitados, não vale upsert por tecla).
  const handleSaveLembrete = useCallback((l) => {
    setLembretes(prev => prev.some(x => x.id === l.id) ? prev.map(x => x.id === l.id ? l : x) : [...prev, l]);
    agendarGravacao(l.id, () =>
      upsertLembrete(l).catch(err => showError("Erro ao salvar o lembrete (rodou a migration_lembretes.sql?): " + err.message)));
  }, [agendarGravacao]);

  const handleDeleteLembrete = useCallback((id) => {
    cancelarGravacao(id);
    const anterior = lembretes.find(l => l.id === id);
    setLembretes(prev => prev.filter(l => l.id !== id));
    // Se o banco recusar, o lembrete volta para a lista em vez de sumir e reaparecer no F5.
    dbDeleteLembrete(id).catch(err => {
      showError("Erro ao excluir o lembrete: " + err.message);
      if (anterior) setLembretes(prev => prev.some(l => l.id === id) ? prev : [...prev, anterior]);
    });
  }, [lembretes, cancelarGravacao]);

  const handleSaveDiario = useCallback((d) => {
    setDiarios(prev => prev.some(x => x.id === d.id) ? prev.map(x => x.id === d.id ? d : x) : [...prev, d]);
    agendarGravacao(d.id, () =>
      upsertDiario(d).catch(err => showError("Erro ao salvar o diário (rodou a migration_diario.sql?): " + err.message)));
  }, [agendarGravacao]);

  const handleDeleteDiario = useCallback((id) => {
    cancelarGravacao(id);
    setDiarios(prev => prev.filter(d => d.id !== id));
    dbDeleteDiario(id).catch(err => showError("Erro ao excluir o registro do diário: " + err.message));
  }, [cancelarGravacao]);

  // Orçamentos livres: mesmo desenho do diário (estado na hora, gravação debounced por id).
  const handleSaveOrcamento = useCallback((o) => {
    setOrcamentos(prev => prev.some(x => x.id === o.id) ? prev.map(x => x.id === o.id ? o : x) : [...prev, o]);
    agendarGravacao(o.id, () =>
      upsertOrcamento(o).then(() => setOrcamentosSemTabela(false)).catch(err => {
        if (/orcamentos/.test(err.message || "") && /does not exist|schema cache/i.test(err.message || "")) setOrcamentosSemTabela(true);
        showError("Erro ao salvar o orçamento (rodou a migration_orcamentos.sql?): " + err.message);
      }));
  }, [agendarGravacao]);

  const handleDeleteOrcamento = useCallback((id) => {
    cancelarGravacao(id);
    const anterior = orcamentos.find(o => o.id === id);
    setOrcamentos(prev => prev.filter(o => o.id !== id));
    navReplace({ type: "orcamentos" });
    dbDeleteOrcamento(id).catch(err => {
      // Orçamento que nunca chegou ao banco (tabela ausente) não tem o que apagar.
      showError("Erro ao excluir o orçamento: " + err.message);
      if (anterior) setOrcamentos(prev => prev.some(o => o.id === id) ? prev : [...prev, anterior]);
    });
  }, [orcamentos, cancelarGravacao]);

  // Há um cronograma com gravação pendente e é justamente o que está aberto agora?
  const isCronoDirty = view.type === "cronograma" && dirtyCronoIds.has(view.id);
  const isCronoDirtyRef = useRef(false);
  isCronoDirtyRef.current = isCronoDirty;
  // Roda a navegação direto, ou adia para depois de perguntar "salvar antes de sair?" se houver pendência.
  const guardNav = useCallback((run) => { if (isCronoDirty) setPendingExit(() => run); else run(); }, [isCronoDirty]);

  // Grava a view no histórico do navegador. Antes de empilhar, guarda o scroll da tela atual
  // na entrada dela — é o que o voltar restaura.
  function escreverHistorico(modo, v) {
    const atual = window.history.state || {};
    const idx = modo === "push" ? (atual.idx || 0) + 1 : (atual.idx || 0);
    if (modo === "push") window.history.replaceState({ ...atual, scrollY: window.scrollY }, "");
    const url = window.location.pathname + viewParaHash(v);
    if (modo === "push") window.history.pushState({ app: true, idx, view: v }, "", url);
    else window.history.replaceState({ app: true, idx, view: v, scrollY: atual.scrollY }, "", url);
    setIdxHistorico(idx);
  }
  const irPara = useCallback((v) => {
    escreverHistorico("push", v);
    setView(v);
    setMenuOpen(false);
    window.scrollTo(0, 0);
  }, []);

  // Navega para uma nova view (nova entrada no histórico do navegador)
  const navTo = useCallback((v) => guardNav(() => irPara(v)), [guardNav, irPara]);
  // Empilha sem o aviso de "não salvo". Só para abrir a impressão do cronograma: a lista
  // `cronogramas` já tem a versão em edição e o timer de gravação mora aqui no App, então ele
  // grava mesmo com o editor desmontado — o aviso só atrapalharia.
  const navToSemGuarda = irPara;
  // Troca a view atual sem criar entrada: parâmetros da própria tela (mês do calendário, item
  // expandido, subtela do estoque que não deve voltar). Não sai da tela, então não pergunta nada.
  const navReplace = useCallback((v) => { escreverHistorico("replace", v); setView(v); setMenuOpen(false); }, []);
  // Volta uma entrada — o mesmo que o botão do navegador. Sem entrada anterior do app (abriu
  // pelo link ou F5 numa aba nova), sobe para a tela-mãe em vez de sair do sistema.
  const back = useCallback(() => guardNav(() => {
    if ((window.history.state?.idx || 0) > 0) { pularGuarda.current = true; window.history.back(); }
    else { const pai = paiDe(viewRef.current); escreverHistorico("replace", pai); setView(pai); }
  }), [guardNav]);
  const goHome = useCallback(() => guardNav(() => irPara({ type: "dashboard" })), [guardNav, irPara]);

  // Voltar/avançar do navegador.
  useEffect(() => {
    function onPop(e) {
      const st = e.state;
      const nova = st?.app && st.view ? st.view : hashParaView(window.location.hash);
      if (!st?.app) window.history.replaceState({ app: true, idx: 0, view: nova }, "");
      if (isCronoDirtyRef.current && !pularGuarda.current) {
        // Cronograma com alteração pendente: desfaz a saída e pergunta. Se o usuário confirmar,
        // volta de novo sem perguntar.
        const atual = viewRef.current;
        window.history.pushState({ app: true, idx: (st?.idx || 0) + 1, view: atual }, "", window.location.pathname + viewParaHash(atual));
        setPendingExit(() => () => { pularGuarda.current = true; window.history.back(); });
        return;
      }
      pularGuarda.current = false;
      scrollAlvo.current = st?.scrollY ?? 0;
      setIdxHistorico(st?.idx || 0);
      setView(nova);
      setMenuOpen(false);
    }
    // Guarda o scroll antes de recarregar/fechar, para o F5 voltar ao mesmo ponto.
    function guardarScroll() { window.history.replaceState({ ...(window.history.state || {}), scrollY: window.scrollY }, ""); }
    window.history.scrollRestoration = "manual"; // o conteúdo chega depois; quem restaura é o efeito abaixo
    window.addEventListener("popstate", onPop);
    window.addEventListener("pagehide", guardarScroll);
    return () => { window.removeEventListener("popstate", onPop); window.removeEventListener("pagehide", guardarScroll); };
  }, []);

  // Restaura o scroll da tela depois que ela renderiza (e depois da carga, no F5). Tenta por
  // alguns quadros porque anexos e capas chegam depois e mudam a altura da página.
  useEffect(() => {
    if (scrollAlvo.current == null || loading) return;
    const y = scrollAlvo.current;
    scrollAlvo.current = null;
    // Reaplica por ~1,5 s (anexos e capa chegam depois e empurram a página), e para assim que o
    // usuário mexer — não dá para brigar com quem está rolando.
    let parado = false;
    const parar = () => { parado = true; };
    const eventos = ["wheel", "touchstart", "keydown", "mousedown"];
    eventos.forEach(ev => window.addEventListener(ev, parar, { passive: true, once: true }));
    const inicio = performance.now();
    const tentar = () => {
      if (parado) return;
      if (Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y);
      if (performance.now() - inicio < 1500) setTimeout(tentar, 80);
      else eventos.forEach(ev => window.removeEventListener(ev, parar));
    };
    requestAnimationFrame(tentar);
    return () => { parado = true; eventos.forEach(ev => window.removeEventListener(ev, parar)); };
  }, [view, loading]);
  const openObra = useCallback((id) => navTo({ type: "gantt", obraId: id }), [navTo]);
  const telaEstoque = useCallback((tela, modo) => (modo === "replace" ? navReplace : navTo)({ type: "estoque", tela }), [navTo, navReplace]);

  const updateObra = useCallback((updated) => {
    setObras(prev => prev.map(o => o.id === updated.id ? updated : o));
    persistObra(updated);
  }, [persistObra]);

  // Espelho do financeiro (Financeiro.jsx): valor do contrato, recebido e o resumo das parcelas
  // gravados na obra pelo caminho normal (fila + trava de versão). Lê a obra mais recente do
  // estado, não a que a tela tinha na mão, para não desfazer uma edição feita no meio.
  const espelharFinanceiro = useCallback((id, campos) => {
    const atual = obrasRef.current.find(o => o.id === id);
    if (atual) updateObra({ ...atual, ...campos });
  }, [updateObra]);

  // Obra nova passa pela fila: nenhuma gravação dela sai antes do INSERT voltar com a versão.
  // INSERT, não upsert: proposta repetida é recusada em vez de sobrescrever a que existe.
  const criarObra = useCallback(async (obra) => {
    await enfileirar(obra.id, async () => { versaoObra.current[obra.id] = await inserirObra(obra); });
    setObras(prev => [...prev, obra]);
  }, [enfileirar]);

  // Atividade automática na coluna de comentários (tipo 'sistema'). Se falhar, não trava nada.
  const registrarAtividade = useCallback((obraId, texto) => {
    inserirComentario({ obraId, texto, autor: lerAutor(), tipo: "sistema" })
      .then(() => setAtividadeVersao(v => v + 1))
      .catch(err => console.warn("registrarAtividade:", err.message));
  }, []);

  // Arquivar / Excluídas / restaurar / excluir de vez (ArquivoObras.jsx). Os três primeiros são
  // só `obra.arquivo` gravado pelo caminho normal (trava de versão). O definitivo espera a
  // gravação pendente chegar ao banco — a função de lá exige a obra já em Excluídas — e passa
  // pela fila da obra, para nenhuma gravação atrasada tentar regravar uma obra apagada.
  const handlePassoArquivo = useCallback(async (obra, passo, por, senha) => {
    const id = obra.id;
    if (passo !== "excluida_definitivo") {
      const nova = comPasso(obra, passo, por);
      updateObra(nova);
      const txt = passo === "restaurada"
        ? (nova.arquivo.estado === "arquivada" ? "Restaurada de Excluídas para Arquivadas" : "Restaurada do arquivo")
        : ACAO_ROTULO[passo];
      inserirComentario({ obraId: id, texto: `${txt} por ${por}`, autor: por, tipo: "sistema" })
        .then(() => setAtividadeVersao(v => v + 1))
        .catch(err => console.warn("registrarAtividade:", err.message));
      return;
    }
    if (conflitosRef.current.has(id)) throw new Error("A obra está em conflito com outra aba. Recarregue antes de excluir.");
    const pendente = obraPendente.current[id];
    if (pendente) { clearTimeout(saveTimers.current[id]); pendente(); }
    await enfileirar(id, async () => {
      if ((revObra.current[id] || 0) !== (revSalva.current[id] || 0))
        throw new Error("A última alteração da obra ainda não chegou ao banco. Tente de novo em instantes.");
      await excluirObraDefinitivo(id, senha, por);
    });
    delete versaoObra.current[id]; delete revObra.current[id]; delete revSalva.current[id]; delete filaObra.current[id];
    setObras(prev => prev.filter(o => o.id !== id));
    if (viewRef.current.type === "gantt" && viewRef.current.obraId === id) navReplace({ type: "obrasPasta", pasta: "excluidas" });
  }, [updateObra, enfileirar, navReplace]);

  // Saída do conflito: descarta a edição local desta obra e traz a versão do banco.
  const recarregarObra = useCallback(async (id) => {
    try {
      const { obra, versao } = await fetchObra(id);
      const t = saveTimers.current;
      if (t[id]) { clearTimeout(t[id]); delete t[id]; }
      delete obraPendente.current[id];
      geracaoObra.current[id] = (geracaoObra.current[id] || 0) + 1;
      versaoObra.current[id] = versao;
      revObra.current[id] = 0;
      revSalva.current[id] = 0;
      conflitosRef.current.delete(id);
      setConflitos([...conflitosRef.current]);
      setObras(prev => prev.map(o => o.id === id ? normObra(obra) : o));
    } catch (err) {
      showError("Não deu para recarregar a obra: " + err.message);
    }
  }, []);

  // "+ Novo cliente / contrato": grava a obra, sobe os anexos e só então abre a obra (senão o
  // bloco de anexos carregaria antes de os arquivos chegarem). O checklist já nasce marcado
  // no que veio anexado.
  const negsRef = useRef([]);
  negsRef.current = comercial.negs;
  const salvarNeg = comercial.salvar;
  const handleNovoContrato = useCallback(async ({ obra, arquivos }) => {
    const conv = conversao;
    const marcar = (o, cats) => {
      const marca = { ck_projeto: cats.has("projeto") || cats.has("foto"), ck_orcamento: cats.has("orcamento"), ck_contrato: cats.has("contrato") };
      return { ...o, checklist: o.checklist.map(c => marca[c.id] && !c.feito ? { ...c, feito: true, feitoEm: hoje() } : c) };
    };
    // Obra nova nasce com a trava de etapas (regrasEtapas.js); as já cadastradas seguem livres.
    const base = normObra({ ...obra, regrasEtapas: VERSAO_REGRAS, criadaEm: hoje(), ...(conv ? { origemComercial: conv.neg.id } : {}) });
    const nova = marcar(base, new Set(arquivos.map(a => a.categoria)));
    await criarObra(nova);
    registrarAtividade(nova.id, conv ? `Obra criada a partir da negociação ${conv.neg.id}` : "Obra cadastrada");
    let atual = nova;
    let mudou = false;
    if (conv) {
      // Fotos e anexos da negociação vêm junto (cópia no Storage, linha nova em obra_anexos) e
      // contam no checklist; a capa escolhida lá vira a capa da obra.
      try {
        const { anexos, mapa } = await copiarAnexos(conv.neg.id, nova.id);
        if (anexos.length) {
          registrarAtividade(nova.id, `Trouxe da negociação ${conv.neg.id}: ${anexos.map(a => a.nome).join(", ")}`);
          atual = marcar(atual, new Set(anexos.map(a => a.categoria)));
          const foto = (conv.neg.capa?.anexoId && mapa[conv.neg.capa.anexoId]) || anexos.find(a => a.categoria === "foto" && /^image\//.test(a.mime));
          if (foto) atual = { ...atual, capa: { anexoId: foto.id, path: foto.path } };
          mudou = true;
        }
      } catch (err) {
        showError("A obra foi criada, mas nem todos os anexos da negociação vieram — anexe o que faltar na obra: " + err.message);
      }
      const n = negsRef.current.find(x => x.id === conv.neg.id) || conv.neg;
      const em = new Date().toISOString();
      salvarNeg({
        ...n, etapa: "convertida", etapaEm: em,
        conversao: { obraId: nova.id, porId: conv.quem.id, porNome: conv.quem.nome, em },
        historico: [...n.historico, { etapa: "convertida", de: n.etapa, em, porId: conv.quem.id, porNome: conv.quem.nome, obs: `obra #${nova.id}` }],
      }, true);
      registrarAtividade(n.id, `Convertida na obra #${nova.id} por ${conv.quem.nome}`);
    }
    if (arquivos.length) {
      const { ok, falhas } = await enviarArquivos(nova.id, arquivos);
      if (ok.length) registrarAtividade(nova.id, `Anexou no cadastro: ${ok.map(a => a.nome).join(", ")}`);
      const foto = ok.find(a => /^image\//.test(a.mime));
      if (foto && !atual.capa) { atual = { ...atual, capa: { anexoId: foto.id, path: foto.path } }; mudou = true; }
      if (falhas.length) showError("A obra foi cadastrada, mas estes anexos não subiram — anexe de novo na obra: " + falhas.join(" · "));
    }
    if (mudou) updateObra(atual);
    setNovoContratoAberto(false);
    setConversao(null);
    navTo({ type: "gantt", obraId: nova.id });
  }, [criarObra, registrarAtividade, updateObra, navTo, conversao, salvarNeg]);

  // Entrada lançada pelo botão de um orçamento de Compras: grava no orçamento o documento que
  // nasceu dele, e o botão vira "📦 No estoque · ENT-…" — não dá para dar entrada duas vezes.
  const marcarEntradaEstoque = useCallback((origem, doc) => {
    setObras(prev => prev.map(o => {
      const cat = o.id === origem.obraId && o.compras ? o.compras[origem.cat] : null;
      if (!cat) return o;
      const marca = { id: doc.id, numero: numeroDoc(doc) };
      const nova = {
        ...o,
        compras: {
          ...o.compras,
          [origem.cat]: {
            ...cat,
            itens: cat.itens.map(it => it.id !== origem.itemId ? it : {
              ...it,
              fornecedores: it.fornecedores.map(f => f.id !== origem.fornId ? f : { ...f, estoqueDoc: marca }),
            }),
          },
        },
      };
      persistObra(nova);
      return nova;
    }));
  }, [persistObra]);

  const handleStatusChange = useCallback((id, status) => {
    const antes = obras.find(o => o.id === id);
    if (antes && antes.status !== status) registrarAtividade(id, `Status: ${antes.status} → ${status}`);
    setObras(prev => {
      const next = prev.map(o => o.id === id ? { ...o, status } : o);
      const changed = next.find(o => o.id === id);
      if (changed) persistObra(changed);
      return next;
    });
  }, [persistObra, obras, registrarAtividade]);

  // Bandeiras manuais da obra, alteradas direto no card da lista
  const handleFlagsChange = useCallback((id, flags) => {
    setObras(prev => {
      const next = prev.map(o => o.id === id ? { ...o, flags } : o);
      const changed = next.find(o => o.id === id);
      if (changed) persistObra(changed);
      return next;
    });
  }, [persistObra]);

  // Agrupamento: "" volta ao automático por nome do cliente, "solo:<id>" separa a obra do grupo,
  // qualquer outra chave junta a obra àquele grupo.
  const handleGrupoChange = useCallback((id, grupo) => {
    setObras(prev => {
      const next = prev.map(o => o.id === id ? { ...o, grupo } : o);
      const changed = next.find(o => o.id === id);
      if (changed) persistObra(changed);
      return next;
    });
  }, [persistObra]);

  // Reordenação manual das obras (arrastar): grava o índice em `ordem` e persiste os que mudaram
  // Atualiza só o `ordem` dos ids recebidos, preservando o resto do array — importante porque
  // agora quem chama pode ser uma pasta (subconjunto), não só a lista completa.
  const handleReorder = useCallback((orderedIds) => {
    setObras(prev => {
      const novaOrdem = new Map(orderedIds.map((id, idx) => [id, idx]));
      const next = prev.map(o => novaOrdem.has(o.id) ? { ...o, ordem: novaOrdem.get(o.id) } : o);
      next.forEach(o => { const antes = prev.find(p => p.id === o.id); if (antes && antes.ordem !== o.ordem) persistObra(o); });
      return next;
    });
  }, [persistObra]);

  const handleSaveEquipe = useCallback((eq) => {
    setEquipes(prev => prev.some(e => e.id === eq.id) ? prev.map(e => e.id === eq.id ? eq : e) : [...prev, eq]);
    dbUpsertEquipe(eq).catch(err => showError("Erro ao salvar equipe: " + err.message));
  }, []);

  // Arquivar em vez de excluir: a linha continua no banco, então os serviços já lançados no
  // calendário seguem achando a equipe (nome, cor, composição) e a O.S. antiga sai igual.
  // Se a gravação falhar a equipe volta como estava — antes ela sumia da tela de qualquer
  // jeito e o usuário só descobria no F5, quando ela reaparecia sozinha.
  const handleArquivarEquipe = useCallback((id) => {
    let anterior = [];
    let alvo = null;
    setEquipes(prev => {
      anterior = prev;
      alvo = prev.find(e => e.id === id);
      return prev.map(e => e.id === id ? { ...e, arquivada: true } : e);
    });
    if (!alvo) return;
    dbUpsertEquipe({ ...alvo, arquivada: true })
      .then(() => {
        // O confirm promete tirar a equipe das obras onde é líder.
        setObras(prev => prev.map(o => {
          if (!(o.equipes || []).includes(id)) return o;
          const limpa = { ...o, equipes: o.equipes.filter(e => e !== id) };
          persistObra(limpa);
          return limpa;
        }));
      })
      .catch(err => {
        setEquipes(anterior);
        showError("Erro ao arquivar equipe (rodou a migration_equipes_arquivada.sql?): " + err.message);
      });
  }, [persistObra]);

  // Exclusão de verdade, só oferecida para equipe arquivada sem serviço e sem obra.
  const handleDeleteEquipe = useCallback((id) => {
    let anterior = [];
    setEquipes(prev => { anterior = prev; return prev.filter(e => e.id !== id); });
    dbDeleteEquipe(id).catch(err => {
      setEquipes(anterior);
      showError("Erro ao excluir equipe: " + err.message);
    });
  }, []);

  const handleReativarEquipe = useCallback((id) => {
    let anterior = [];
    let alvo = null;
    setEquipes(prev => {
      anterior = prev;
      alvo = prev.find(e => e.id === id);
      return prev.map(e => e.id === id ? { ...e, arquivada: false } : e);
    });
    if (!alvo) return;
    dbUpsertEquipe({ ...alvo, arquivada: false }).catch(err => {
      setEquipes(anterior);
      showError("Erro ao reativar equipe: " + err.message);
    });
  }, []);

  const cronoTimer = useRef({});
  const handleSaveCronograma = useCallback((cr) => {
    setCronogramas(prev => {
      const exists = prev.find(x => x.id === cr.id);
      return exists ? prev.map(x => x.id === cr.id ? cr : x) : [cr, ...prev];
    });
    setDirtyCronoIds(prev => prev.has(cr.id) ? prev : new Set(prev).add(cr.id));
    const t = cronoTimer.current;
    if (t[cr.id]) clearTimeout(t[cr.id]);
    t[cr.id] = setTimeout(() => {
      upsertCronograma(cr)
        .then(() => setDirtyCronoIds(prev => { if (!prev.has(cr.id)) return prev; const n = new Set(prev); n.delete(cr.id); return n; }))
        .catch(err => showError("Erro ao salvar cronograma: " + err.message));
    }, 700);
  }, []);
  // Força gravação imediata (botão "Salvar" do editor / confirmação ao sair), sem esperar o debounce.
  const handleSaveCronogramaNow = useCallback(async (cr) => {
    const t = cronoTimer.current;
    if (t[cr.id]) { clearTimeout(t[cr.id]); delete t[cr.id]; }
    try {
      await upsertCronograma(cr);
      setDirtyCronoIds(prev => { if (!prev.has(cr.id)) return prev; const n = new Set(prev); n.delete(cr.id); return n; });
    } catch (err) {
      showError("Erro ao salvar cronograma: " + err.message);
    }
  }, []);
  // Espera o banco: o popup de senha mostra o erro e o cronograma só some da tela depois de apagado.
  const handleDeleteCronograma = useCallback(async (id) => {
    // Sem isto, uma edição feita logo antes de excluir gravava depois do DELETE e o cronograma
    // reaparecia no F5.
    const t = cronoTimer.current;
    if (t[id]) { clearTimeout(t[id]); delete t[id]; }
    const cr = cronogramas.find(x => x.id === id);
    await dbDeleteCronograma(id);
    setDirtyCronoIds(prev => { if (!prev.has(id)) return prev; const n = new Set(prev); n.delete(id); return n; });
    setCronogramas(prev => prev.filter(x => x.id !== id));
    if (cr?.obraId) registrarAtividade(cr.obraId, `Cronograma "${cr.titulo}" excluído`);
  }, [cronogramas, registrarAtividade]);

  // Agenda obra × obra uma vez só: alimenta a tela macro e o início herdado do editor de cada obra.
  // Cronograma de obra arquivada/excluída sai do macro (e do planejado), como a própria obra.
  // Os derivados de todos os cronogramas (macro, calendário planejado, avisos) andam um passo atrás
  // da digitação: o editor usa o `cronogramas` imediato e o resto recalcula em segundo plano, sem
  // travar a tecla. O `agendar` tem cache por cronograma, então só o editado é reagendado.
  const cronogramasAdiados = useDeferredValue(cronogramas);
  const cronogramasAtivos = useMemo(() => {
    const inativas = new Set(obrasTodas.filter(o => !obraAtiva(o)).map(o => o.id));
    return inativas.size ? cronogramasAdiados.filter(c => !inativas.has(c.obraId)) : cronogramasAdiados;
  }, [cronogramasAdiados, obrasTodas]);
  const macro = useMemo(() => agendarMacro(cronogramasAtivos), [cronogramasAtivos]);
  // O Calendário mostra a agenda manual + os dias das tarefas com equipe no cronograma (derivados,
  // nunca gravados). Ajustar um dia planejado no calendário grava uma linha real com a `origem`.
  const planejados = useMemo(() => servicosPlanejados(cronogramasAdiados, macro, obras), [cronogramasAdiados, macro, obras]);
  planejadosRef.current = planejados;
  const agendaEf = useMemo(() => agendaEfetiva(agenda, planejados), [agenda, planejados]);
  const choques = useMemo(() => conflitosAgenda(agendaEf), [agendaEf]);
  // Por cronograma: { [taskId]: texto } das tarefas cuja equipe tem outro serviço no mesmo dia.
  const choquesPorCrono = useMemo(() => {
    const porId = Object.fromEntries(agendaEf.map(a => [a.id, a]));
    const out = {};
    for (const ch of choques) {
      const eq = equipes.find(e => e.id === ch.equipeId)?.nome || "Equipe";
      const outras = ch.obraIds.map(id => "#" + (obras.find(o => o.id === id)?.numero || id)).join(", ");
      for (const sid of ch.servicos) {
        const o = porId[sid]?.origem;
        if (!o) continue;
        const m = out[o.cronoId] || (out[o.cronoId] = {});
        if (!m[o.taskId]) m[o.taskId] = `${eq} em mais de uma obra em ${ch.dia.split("-").reverse().join("/")} (${outras}) — ${ch.motivo}`;
      }
    }
    return out;
  }, [choques, agendaEf, equipes, obras]);
  // Contador do menu: obras abertas com algum aviso crítico (sem os anexos, que a central lê à parte).
  const ctxAvisos = useMemo(() => ({ agenda: agendaEf, cronogramas: cronogramasAdiados, macro, conflitos: choques, diarios, hoje: hoje() }),
    [agendaEf, cronogramasAdiados, macro, choques, diarios]);
  const nAprovacoes = useMemo(() => contarAguardando(obras), [obras]);
  // O 🔔 rotula pelo id da obra; aviso do Comercial (e @menção na ficha da negociação) traz o NEG-….
  const obrasENegs = useMemo(() => [...obras, ...comercial.negs.map(n => ({ id: n.id, numero: n.numero, cliente: n.cliente }))], [obras, comercial.negs]);
  // Aviso de compra no 🔔. Falhar o aviso não desfaz a gravação: só avisa na faixa vermelha.
  const avisoCompra = useCallback((aviso) => {
    notificarCompra(aviso).catch(err => showError("A compra foi gravada, mas o aviso no 🔔 não saiu: " + err.message));
  }, []);
  const nAvisosCriticos = useMemo(() => obras.filter(o => o.status !== "Concluído"
    && avisosDaObra(o, ctxAvisos).some(a => a.nivel === "erro")).length, [obras, ctxAvisos]);

  // Obra aberta: o cronograma dela embutido na seção 📅.
  const onCriarCronogramaObra = useCallback((obra, comModelo, temVidros) => {
    const titulo = `Proposta ${obra.numero}`;
    const cr = comModelo ? novoCronogramaComModelo(titulo, obra, temVidros) : novoCronograma(titulo, obra);
    if (!comModelo) cr.config.dataBase = obra.dataInicio || cr.config.dataBase;
    handleSaveCronograma(cr);
    registrarAtividade(obra.id, comModelo ? "Cronograma criado a partir dos itens" : "Cronograma criado");
  }, [handleSaveCronograma, registrarAtividade]);

  // Aprovar o diário fecha o dia e leva o realizado para o cronograma: cada atividade ligada a uma
  // tarefa grava o `percent` dela. Quando todas as tarefas de um item numa etapa chegam a 100%,
  // a etapa do item é marcada — se a trava de etapas (regrasEtapas.js) deixar; senão só avisa.
  const handleAprovarDiario = useCallback((d) => {
    handleSaveDiario(d);
    const porCrono = {};
    for (const at of d.atividades) {
      if (at.taskId == null || !at.cronoId || !at.resultado || at.percent == null) continue;
      (porCrono[at.cronoId] ||= []).push(at);
    }
    const obra = obras.find(o => o.id === d.obraId);
    let obraNova = obra;
    let nTarefas = 0;
    const travadas = [];
    for (const [cronoId, ats] of Object.entries(porCrono)) {
      const cr = cronogramas.find(c => c.id === cronoId);
      if (!cr) continue;
      const tasks = cr.tasks.map(t => {
        const at = ats.find(a => a.taskId === t.id);
        if (!at) return t;
        nTarefas++;
        return { ...t, percent: clampPercent(at.percent) };
      });
      handleSaveCronograma({ ...cr, tasks });
      if (!obraNova || cr.obraId !== obraNova.id) continue;
      // Etapas dos itens: só as que esta aprovação tocou e que ficaram completas no cronograma.
      const tocadas = new Set(ats.map(a => tasks.find(t => t.id === a.taskId)).filter(t => t && t.itemId != null && t.etapa).map(t => `${t.itemId}|${t.etapa}`));
      for (const chave of tocadas) {
        const [itemId, etapa] = chave.split("|");
        const todas = tasks.filter(t => String(t.itemId) === itemId && t.etapa === etapa && !naoSeAplica(t));
        if (!todas.every(t => clampPercent(t.percent) >= 100)) continue;
        const item = obraNova.itens.find(i => String(i.id) === itemId);
        if (!item || item.etapas?.[etapa]?.feito) continue;
        const lib = liberacaoEtapa(obraNova, item, etapa);
        if (!lib.ok) { travadas.push(`#${item.id} ${etapa}: ${lib.motivo}`); continue; }
        obraNova = { ...obraNova, itens: obraNova.itens.map(i => i.id === item.id
          ? { ...i, etapas: { ...i.etapas, [etapa]: { ...i.etapas[etapa], feito: true } } } : i) };
      }
    }
    if (obraNova && obraNova !== obra) updateObra(obraNova);
    if (obra) registrarAtividade(obra.id, `Diário de ${d.dia.split("-").reverse().join("/")} aprovado por ${d.aprovadoPor}`
      + (nTarefas ? ` · ${nTarefas} tarefa(s) atualizada(s) no cronograma` : ""));
    if (travadas.length) showError(`Tarefa(s) concluída(s), mas a etapa do item não foi marcada pela trava: ${travadas.join(" · ")}`);
  }, [handleSaveDiario, handleSaveCronograma, obras, cronogramas, updateObra, registrarAtividade]);

  const handleImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportError("");
    try {
      const { _fallback, _motivo, ...lida } = await parsePDFFileComIA(file);
      if (!lida.numero) throw new Error("Número da proposta não encontrado");
      // Todas, inclusive arquivadas: a proposta continua ocupando o número.
      const existente = obrasTodas.find(o => o.id === lida.id || String(o.numero) === String(lida.numero));
      let id;
      if (existente) {
        // Obra que já existe: só troca itens e valor, e pergunta antes (ver mesclarImportacao).
        const sairam = existente.itens.filter(i => !lida.itens.some(n => n.id === i.id)).length;
        const ok = window.confirm(
          `A proposta #${lida.numero} já está cadastrada.\n\n` +
          `Atualizar os itens (${lida.itens.length}) e o valor total a partir deste PDF?` +
          (sairam ? `\n${sairam} item(ns) que não estão no PDF novo saem da lista (a versão anterior fica no histórico).` : "") +
          "\n\nCadastro, anexos, comentários, compras, financeiro e as etapas/datas dos itens são mantidos.");
        if (!ok) return;
        id = existente.id;
        updateObra(mesclarImportacao(existente, lida));
        registrarAtividade(id, `Itens e valor atualizados pelo PDF "${file.name}"`);
      } else {
        const nova = normObra({ ...lida, regrasEtapas: VERSAO_REGRAS, criadaEm: hoje() });
        await criarObra(nova);
        id = nova.id;
        registrarAtividade(id, `Obra importada do PDF "${file.name}"`);
      }
      // O próprio PDF fica guardado na obra. Sem a migration de anexos, só não guarda.
      enviarArquivos(id, [{ file, categoria: "orcamento" }])
        .then(({ ok }) => { if (ok.length) setAtividadeVersao(v => v + 1); });
      if (_fallback) showError(`Obra importada com extração local (IA indisponível: ${_motivo || "sem resposta"}) — confira os itens.`);
      navTo({ type: "gantt", obraId: id });
    } catch (err) {
      showError("Erro ao importar: " + err.message);
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  };

  // Cópia de tudo que está no banco, para ficar com a empresa (independe do plano do Supabase).
  // Leva o financeiro inteiro, então pede os valores liberados — mesma regra do CSV do estoque.
  const exportarDados = async () => {
    setMenuOpen(false);
    if (!valoresVisiveis) {
      pedirSenha();
      showError("Libere os valores e clique em Exportar dados de novo — o backup leva o financeiro completo.");
      return;
    }
    try {
      const backup = await fetchBackupCompleto();
      const blob = new Blob([JSON.stringify(backup, null, 1)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `centauro-backup-${hoje()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (err) {
      showError("Erro ao exportar: " + err.message);
    }
  };

  // Sair espera as gravações pendentes: o timer que disparasse já sem sessão era barrado pelo
  // RLS, voltava sem linha e virava um falso "conflito" que travava a obra no próximo login.
  const handleLogout = async () => {
    ocultarValores();
    gravarPendentesAgora();
    for (const [id, executar] of Object.entries(obraPendente.current)) { clearTimeout(saveTimers.current[id]); executar(); }
    await Promise.all(Object.values(filaObra.current));
    versaoObra.current = {}; filaObra.current = {}; revObra.current = {}; revSalva.current = {};
    conflitosRef.current = new Set(); setConflitos([]);
    await supabase.auth.signOut();
    goHome();
  };

  // Portões de acesso
  if (!authReady) return <CenteredMsg>Carregando…</CenteredMsg>;
  if (!session)   return <LoginScreen />;

  // Views de impressão ocupam a tela toda (sem o shell do app). No F5 direto numa folha, espera
  // a carga — senão aparecia "não encontrada" enquanto os dados chegavam.
  if (loading && ["relatorio", "print", "medicaoPrint", "osPrint", "diarioPrint", "cronogramaPrint", "estoqueEtiquetas", "orcamentoPrint"].includes(view.type)) {
    return <CenteredMsg>Carregando…</CenteredMsg>;
  }
  if (view.type === "print") {
    const o = obrasTodas.find(x => x.id === view.obraId);
    return o ? <PrintView obra={o} onBack={back} /> : <CenteredMsg>Obra não encontrada</CenteredMsg>;
  }
  if (view.type === "relatorio") {
    return <RelatorioPrint tipo={view.tipo} obras={obras} agenda={agendaEf} cronogramas={cronogramas} equipes={equipes} ctxAvisos={ctxAvisos}
      inicio={view.inicio} fim={view.fim} personalizar={!!view.personalizar} onBack={back}
      onPeriodo={(inicio, fim) => navReplace({ type: "relatorio", tipo: view.tipo, inicio, fim })} />;
  }
  if (view.type === "medicaoPrint") {
    const o = obrasTodas.find(x => x.id === view.obraId);
    return o ? <MedicaoPrint obra={o} modoInicial={view.modo} onBack={back} /> : <CenteredMsg>Obra não encontrada</CenteredMsg>;
  }
  if (view.type === "osPrint") {
    return <OrdemServicoPrint agenda={agendaEf} obras={obras} equipes={equipes}
      inicio={view.inicio} fim={view.fim} onBack={back} />;
  }
  if (view.type === "diarioPrint") {
    return <DiarioPrint diarios={diarios} obras={obras} equipes={equipes}
      obraId={view.obraId} inicio={view.inicio} fim={view.fim} onBack={back} />;
  }
  if (view.type === "estoqueDoc") {
    return <EstoqueDocumentoPrint docId={view.docId} equipes={equipes} onBack={back} />;
  }
  if (view.type === "cronogramaPrint") {
    const cr = cronogramas.find(x => x.id === view.id);
    const m = macro.mapa[view.id];
    return cr
      ? <CronogramaPrint cronograma={cr} obras={obras} onBack={back}
          dataBaseEfetiva={m?.origemId ? m.dataBaseEfetiva : ""}
          origemInicio={m?.origemId ? cronogramas.find(x => x.id === m.origemId)?.titulo : ""} />
      : <CenteredMsg>Cronograma não encontrado</CenteredMsg>;
  }
  if (view.type === "orcamentoPrint") {
    const orc = orcamentos.find(x => x.id === view.id);
    return orc ? <OrcamentoPrint orcamento={orc} onBack={back} /> : <CenteredMsg>Orçamento não encontrado</CenteredMsg>;
  }
  if (view.type === "estoqueEtiquetas") {
    return <EtiquetasPrint itens={estoqueItens} itemIds={view.itemIds} onBack={back} />;
  }

  const userEmail = session.user?.email || "";
  // Todas: obra arquivada/excluída abre pela própria pasta, com a faixa de aviso.
  const selectedObra = view.type === "gantt" ? obrasTodas.find(o => o.id === view.obraId) : null;
  const crObra = selectedObra ? cronogramaDaObra(cronogramas, selectedObra.id) : null;
  const datasItensObra = selectedObra ? datasDosItens(cronogramas, macro, selectedObra.id) : {};
  const andamentoSel = selectedObra && crObra ? andamentoObra(cronogramas, macro, selectedObra.id) : null;
  const crResumo = (() => {
    const m = crObra && macro.mapa[crObra.id];
    if (!m || !m.termino) return "";
    const extras = cronogramasDaObra(cronogramas, selectedObra.id).length - 1;
    return `${m.percent}% · ${fmtDataHora(m.inicio).split(" ")[0]} → ${fmtDataHora(m.termino).split(" ")[0]}`
      + (andamentoSel?.atrasoDias ? ` · ~${andamentoSel.atrasoDias}d de atraso` : "")
      + (extras > 0 ? ` · +${extras} cronograma(s) extra` : "");
  })();
  const canGoBack = idxHistorico > 0 || view.type !== "dashboard";
  const tituloView = { comercial: "💼 Comercial", aprovacoes: "Aprovações de compra", mensagens: "Mensagens", configuracoes: "Configurações", relatorios: "Relatórios", avisos: "Central de avisos", dashboard: "Obras", calendar: "Calendário de Obras", diario: "Diário de Obras", equipes: "Equipes", estoque: "Estoque", financeiro: "Financeiro", orcamentos: "Orçamentos", cronogramas: "Cronograma", cronograma: "Cronograma" };

  return (
    <ComunicacaoProvider userId={userId}>
    <LiberaValores />
    <div style={{ fontFamily: "'Segoe UI', sans-serif", background: "#f1f5f9", minHeight: "100vh", color: "#1e293b" }}>
      <SideMenu open={menuOpen} onClose={() => setMenuOpen(false)} current={view.type} nAvisos={nAvisosCriticos} nAprovacoes={nAprovacoes} negs={comercial.negs}
        onNav={(key) => navTo({ type: key })}
        onImport={() => { setMenuOpen(false); fileRef.current.click(); }}
        onExportar={exportarDados} />

      {/* Top bar: menu · logo · voltar · título — usuário · sair */}
      <div style={{ background: "#1a1a1a", padding: "12px 20px", display: "flex", alignItems: "center", gap: 14 }}>
        <button onClick={() => setMenuOpen(true)} title="Menu"
          style={{ background: "transparent", color: "#fff", border: "none", fontSize: 22, lineHeight: 1, cursor: "pointer", padding: 4 }}>☰</button>
        <div style={{ cursor: "pointer" }} onClick={goHome}>
          <img src={logoWhite} alt="Centauro Esquadrias" style={{ height: 34, display: "block" }} />
        </div>
        {canGoBack && (
          <button onClick={back} title="Voltar"
            style={{ background: "transparent", color: "#e2e8f0", border: "1px solid #333", borderRadius: 8, padding: "6px 14px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>← Voltar</button>
        )}
        <div style={{ color: "#9ca3af", fontSize: 13, fontWeight: 600, marginLeft: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {selectedObra
            ? `#${selectedObra.numero} — ${selectedObra.cliente}`
            : view.type === "obrasPasta"
              ? ({ concluidas: "📁 Obras Concluídas", arquivadas: "🗄 Obras Arquivadas", excluidas: "🗑 Obras Excluídas" }[view.pasta] || "📁 Obras em Andamento")
              : view.type === "comercial" && view.id
                ? `💼 ${view.id} — ${comercial.negs.find(n => n.id === view.id)?.cliente || ""}`
                : view.type === "comercial" && view.pasta
                  ? ({ andamento: "💼 Negociações em andamento", declinadas: "💼 Negociações declinadas", convertidas: "💼 Convertidas em obra" }[view.pasta] || "💼 Comercial")
                  : (tituloView[view.type] || "")}
        </div>

        <div style={{ marginLeft: "auto", display: "flex", gap: 12, alignItems: "center" }}>
          {importError && (
            <span style={{ background: "#fee2e2", color: "#dc2626", borderRadius: 6, padding: "5px 12px", fontSize: 12, fontWeight: 600 }}>{importError}</span>
          )}
          {selectedObra && (
            <button onClick={() => navTo({ type: "print", obraId: selectedObra.id })}
              style={{ background: "#10b981", color: "#fff", border: "none", borderRadius: 8, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Nota de Serviço</button>
          )}
          <SinoNotificacoes obras={obrasENegs} onAbrirObra={obraId => navTo(/^NEG-/.test(obraId) ? { type: "comercial", id: obraId } : { type: "gantt", obraId })}
            onAbrir={n => /^NEG-/.test(n.obraId || "") ? navTo({ type: "comercial", id: n.obraId })
              : n.tipo === "compra_pedido" ? navTo({ type: "aprovacoes" })
              : n.obraId ? navTo(n.tipo.startsWith("compra_") ? { type: "gantt", obraId: n.obraId, secao: "compras" } : n.tipo === "portal_mensagem" ? { type: "gantt", obraId: n.obraId, secao: "portal" } : { type: "gantt", obraId: n.obraId }) : null} />
          <BotaoMensagens onAbrir={() => navTo({ type: "mensagens" })} />
          <OlhoFinanceiro escuro size={16} />
          <MeuPerfil email={userEmail} />
          <button onClick={handleLogout} title="Sair"
            style={{ background: "transparent", color: "#9ca3af", border: "1px solid #333", borderRadius: 8, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Sair</button>
        </div>
      </div>
      <input ref={fileRef} type="file" accept=".pdf" style={{ display: "none" }} onChange={handleImport} />

      {/* Conflito de versão: fica até recarregar — não é a faixa temporária do showError */}
      {conflitos.length > 0 && (
        <div style={{ background: "#fef2f2", borderBottom: "1px solid #fecaca", padding: "10px 20px", fontSize: 13, color: "#991b1b", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: 1, minWidth: 260 }}>
            ⚠ A obra <b>{conflitos.map(id => "#" + (obrasTodas.find(o => o.id === id)?.numero || id)).join(", ")}</b> foi alterada em outra aba ou
            outro computador depois que você abriu. Para não apagar o que a outra pessoa gravou, <b>suas últimas alterações nela não foram
            salvas</b>. Recarregue a obra e refaça o que faltar.
          </span>
          {conflitos.map(id => (
            <button key={id} onClick={() => recarregarObra(id)}
              style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>
              Recarregar #{obrasTodas.find(o => o.id === id)?.numero || id}
            </button>
          ))}
        </div>
      )}

      {/* Conteúdo */}
      {loading
        ? <div style={{ textAlign: "center", padding: 80, color: "#64748b", fontSize: 15 }}>Carregando obras…</div>
        : view.type === "gantt"
          ? (selectedObra ? <GanttView key={selectedObra.id} obra={selectedObra} onChange={updateObra} equipes={equipes} fornecedores={fornecedoresConhecidos(obras)}
              cronograma={crObra} cronogramaResumo={crResumo} datasItens={datasItensObra} andamento={andamentoSel}
              onCriarCronograma={(comModelo, temVidros) => onCriarCronogramaObra(selectedObra, comModelo, temVidros)}
              cronogramaSlot={crObra && (
                <CronogramaEditor key={crObra.id} embutido cronograma={crObra} obras={obras} equipes={equipes} onChange={handleSaveCronograma}
                  dirty={dirtyCronoIds.has(crObra.id)} onSalvarAgora={handleSaveCronogramaNow}
                  conflitos={choquesPorCrono[crObra.id] || {}}
                  onImprimir={id => navToSemGuarda({ type: "cronogramaPrint", id })}
                  onAbrirGeral={id => navTo({ type: "cronograma", id })}
                  onExcluir={handleDeleteCronograma}
                  dataBaseEfetiva={macro.mapa[crObra.id]?.origemId ? macro.mapa[crObra.id].dataBaseEfetiva : ""}
                  origemInicio={macro.mapa[crObra.id]?.origemId ? cronogramas.find(x => x.id === macro.mapa[crObra.id].origemId)?.titulo : ""} />
              )}
              portalSlot={<PortalObra obra={selectedObra} cronogramas={cronogramasDaObra(cronogramas, selectedObra.id)} macro={macro}
                onSalvarCronograma={handleSaveCronograma} onAtividade={texto => registrarAtividade(selectedObra.id, texto)}
                onVerComoCliente={() => navTo({ type: "portalPreview", obraId: selectedObra.id })} />}
              itemAberto={view.itemId ?? null} secaoFoco={view.secao || null}
              onImprimirMedicao={modo => navTo({ type: "medicaoPrint", obraId: selectedObra.id, modo })}
              onItemAberto={id => navReplace(id == null ? { type: "gantt", obraId: selectedObra.id } : { type: "gantt", obraId: selectedObra.id, itemId: id })}
              onAtividade={texto => registrarAtividade(selectedObra.id, texto)} atividadeVersao={atividadeVersao}
              onPassoArquivo={handlePassoArquivo} onAvisoCompra={avisoCompra}
              onAbrirNegociacao={id => navTo({ type: "comercial", id })}
              onAbrirFinanceiro={id => navTo({ type: "financeiro", obraId: id })}
              onAbrirDocEstoque={docId => navTo({ type: "estoqueDoc", docId })}
              onEntradaEstoque={origem => navTo({ type: "estoque", entradaCompra: {
                ...origem, obraId: selectedObra.id, obraRotulo: `#${selectedObra.numero} — ${selectedObra.cliente}`,
              } })} /> : <CenteredMsg>Obra não encontrada</CenteredMsg>)
          : view.type === "portalPreview"
            ? <PortalCliente previewObraId={view.obraId} onVoltar={back} />
          : view.type === "calendar"
            ? <CalendarView obras={obras} equipes={equipes} agenda={agendaEf} choques={choques} lembretes={lembretes}
                mesSel={view.mes} diaSel={view.dia} onVoltarDia={back}
                onNavegar={(p, modo) => (modo === "push" ? navTo : navReplace)({ type: "calendar", ...p })}
                onSalvarAgendamento={handleSaveAgendamento} onExcluirAgendamento={handleDeleteAgendamento}
                onSalvarLembrete={handleSaveLembrete} onExcluirLembrete={handleDeleteLembrete}
                onSelectObra={openObra}
                onEmitirOS={(inicio, fim) => navTo({ type: "osPrint", inicio, fim })}
                onRelatorio={(inicio, fim) => navTo({ type: "relatorio", tipo: "agenda", inicio, fim })} />
            : view.type === "diario"
            ? <DiarioView obras={obras} equipes={equipes} agenda={agendaEf} diarios={diarios} cronogramas={cronogramas} macro={macro}
                onAprovar={handleAprovarDiario}
                obraId={view.obraId || null} diarioId={view.diarioId || null}
                onNavegar={p => navTo({ type: "diario", ...p })} onVoltar={back}
                onSalvar={handleSaveDiario} onExcluir={handleDeleteDiario} onAbrirObra={openObra}
                onImprimir={(obraId, inicio, fim) => navTo({ type: "diarioPrint", obraId, inicio, fim })} />
            : view.type === "equipes"
              ? <EquipesView equipes={equipes} onSalvar={handleSaveEquipe} onArquivar={handleArquivarEquipe}
                  onReativar={handleReativarEquipe} onExcluir={handleDeleteEquipe} obras={obras} agenda={agendaEf} />
              : view.type === "cronogramas"
                ? <CronogramaMacroView cronogramas={cronogramasAtivos} obras={obras} macro={macro}
                    onNovo={(titulo, obra) => { const cr = novoCronograma(titulo, obra); handleSaveCronograma(cr); navTo({ type: "cronograma", id: cr.id }); }}
                    onNovoComModelo={(titulo, obra, temVidros) => { const cr = novoCronogramaComModelo(titulo, obra, temVidros); handleSaveCronograma(cr); navTo({ type: "cronograma", id: cr.id }); }}
                    onAbrir={(id) => navTo({ type: "cronograma", id })}
                    onChange={handleSaveCronograma}
                    onExcluir={handleDeleteCronograma} />
                : view.type === "cronograma"
                  ? (cronogramas.find(x => x.id === view.id)
                      ? (() => {
                          const cr = cronogramas.find(x => x.id === view.id);
                          const obraCr = cr.obraId ? obras.find(o => o.id === cr.obraId) || null : null;
                          return (
                            <>
                              <CronogramaEditor cronograma={cr} obras={obras} onChange={handleSaveCronograma}
                                equipes={equipes} conflitos={choquesPorCrono[view.id] || {}}
                                dirty={dirtyCronoIds.has(view.id)} onSalvarAgora={handleSaveCronogramaNow}
                                onImprimir={id => navToSemGuarda({ type: "cronogramaPrint", id })}
                                onExcluir={async id => { await handleDeleteCronograma(id); navReplace({ type: "cronogramas" }); }}
                                dataBaseEfetiva={macro.mapa[view.id]?.origemId ? macro.mapa[view.id].dataBaseEfetiva : ""}
                                origemInicio={macro.mapa[view.id]?.origemId ? cronogramas.find(x => x.id === macro.mapa[view.id].origemId)?.titulo : ""} />
                              {/* Rolando para baixo do Gantt: o resumo da obra e os atalhos (PainelCronograma.jsx). */}
                              <PainelCronograma cronograma={cr} obra={obraCr} macro={macro} diarios={diarios} equipes={equipes}
                                ctxAvisos={ctxAvisos} conflitos={choquesPorCrono[view.id] || {}}
                                acoes={{
                                  abrirObra: obraCr ? secao => navTo(secao ? { type: "gantt", obraId: obraCr.id, secao } : { type: "gantt", obraId: obraCr.id }) : null,
                                  abrirDiario: obraCr ? diarioId => navTo(diarioId ? { type: "diario", obraId: obraCr.id, diarioId } : { type: "diario", obraId: obraCr.id }) : null,
                                  abrirFinanceiro: obraCr ? () => navTo({ type: "financeiro", obraId: obraCr.id }) : null,
                                  abrirCalendario: () => navTo({ type: "calendar" }),
                                  abrirAvisos: () => navTo({ type: "avisos" }),
                                  verComoCliente: obraCr ? () => navTo({ type: "portalPreview", obraId: obraCr.id }) : null,
                                  imprimir: () => navToSemGuarda({ type: "cronogramaPrint", id: view.id }),
                                }} />
                            </>
                          );
                        })()
                      : <CenteredMsg>Cronograma não encontrado</CenteredMsg>)
                  : view.type === "estoque"
                    ? <EstoqueView itens={estoqueItens} erroCarga={estoqueErro} obras={obras} equipes={equipes}
                        fornecedores={fornecedoresConhecidos(obras)}
                        tela={view.tela || null} onTela={telaEstoque} onVoltar={back}
                        entradaCompra={view.entradaCompra || null} onEntradaCompraLancada={marcarEntradaEstoque}
                        onRecarregar={recarregarEstoque}
                        onImprimirDoc={docId => navTo({ type: "estoqueDoc", docId })}
                        onImprimirEtiquetas={itemIds => navTo({ type: "estoqueEtiquetas", itemIds })} />
                  : view.type === "orcamentos"
                    ? <OrcamentosView orcamentos={orcamentos} obras={obras} orcamentoId={view.id || null} erroTabela={orcamentosSemTabela}
                        onAbrir={id => navTo({ type: "orcamentos", id })}
                        onSalvar={handleSaveOrcamento} onExcluir={handleDeleteOrcamento}
                        onImprimir={id => navTo({ type: "orcamentoPrint", id })} />
                  : view.type === "comercial"
                    ? <ComercialView negs={comercial.negs} semTabela={comercial.semTabela} conflitos={comercial.conflitos} excluidos={comercial.excluidos}
                        onExcluir={comercial.excluir}
                        pasta={view.pasta || null} negId={view.id || null} obras={obrasTodas} orcamentos={orcamentos} atividadeVersao={atividadeVersao}
                        onNavegar={(p, substituir) => (substituir ? navReplace : navTo)({ type: "comercial", ...p })}
                        onSalvar={comercial.salvar} onCriar={comercial.criar} onRecarregar={comercial.recarregar}
                        onAtividade={registrarAtividade} onErro={showError} onAbrirObra={openObra}
                        onConverter={(neg, quem) => setConversao({ neg, quem })} />
                  : view.type === "financeiro"
                    ? <FinanceiroView obras={obras} obraId={view.obraId || null}
                        onAbrirFicha={id => navTo({ type: "financeiro", obraId: id })} onVoltar={back}
                        onAbrirObra={id => navTo({ type: "gantt", obraId: id, secao: "financeiro" })}
                        onEspelhar={espelharFinanceiro} onAtividade={registrarAtividade}
                        onRelatorio={() => navTo({ type: "relatorio", tipo: "financeiro" })} />
                  : view.type === "configuracoes"
                    ? <ConfiguracoesView />
                  : view.type === "mensagens"
                    ? <ChatView conversa={view.conversa || null} obras={obras}
                        onConversa={conversa => navReplace({ type: "mensagens", conversa })}
                        onAbrirObra={openObra} />
                  : view.type === "relatorios"
                    ? <RelatoriosHub onAbrir={(tipo, personalizar) => navTo({ type: "relatorio", tipo, ...(personalizar ? { personalizar: true } : {}) })} />
                  : view.type === "aprovacoes"
                    ? <AprovacoesCompra obras={obras} onAtualizarObra={updateObra} onAvisoCompra={avisoCompra}
                        onAtividade={registrarAtividade}
                        onAbrirObra={obraId => navTo({ type: "gantt", obraId, secao: "compras" })} />
                  : view.type === "avisos"
                    ? <CentralAvisos obras={obras} ctxAvisos={ctxAvisos}
                        onRelatorio={() => navTo({ type: "relatorio", tipo: "avisos" })}
                        onAbrirObra={(obraId, secao) => navTo(secao ? { type: "gantt", obraId, secao } : { type: "gantt", obraId })} />
                    : view.type === "obrasPasta" && (view.pasta === "arquivadas" || view.pasta === "excluidas")
                      ? <PastaArquivo key={view.pasta} obras={obrasTodas} pasta={view.pasta} onAbrir={openObra} onPasso={handlePassoArquivo} />
                    : view.type === "obrasPasta"
                      ? <ObrasPasta obras={obras} pasta={view.pasta} onSelect={openObra} onStatusChange={handleStatusChange} onReorder={handleReorder} onFlagsChange={handleFlagsChange} onGrupoChange={handleGrupoChange} equipes={equipes}
                          onNovoContrato={() => setNovoContratoAberto(true)} />
                      : <Dashboard obras={obras} obrasTodas={obrasTodas} onAbrirPasta={(pasta) => navTo({ type: "obrasPasta", pasta })}
                          onNovoContrato={() => setNovoContratoAberto(true)} />
      }

      <NovoContrato open={novoContratoAberto || !!conversao} obras={obras} onFechar={() => { setNovoContratoAberto(false); setConversao(null); }}
        inicial={conversao ? {
          negId: conversao.neg.id,
          dados: {
            numero: conversao.neg.orcamento.numeroProposta, cliente: conversao.neg.cliente, obra: conversao.neg.obra,
            cidade: conversao.neg.cidade, vendedor: conversao.neg.vendedor || conversao.neg.vendedorNome, cadastro: conversao.neg.cadastro,
            valorTotal: conversao.neg.orcamento.valor || conversao.neg.valorEstimado, dataContrato: hoje(),
          },
        } : null}
        onLerPdf={parsePDFFileComIA} onSalvar={handleNovoContrato} />

      <Modal open={pendingExit !== null} title="Alterações não salvas" onClose={() => setPendingExit(null)}>
        <div style={{ fontSize: 13, color: "#475569", marginBottom: 18 }}>
          Este cronograma tem alterações que ainda não foram salvas. Deseja salvar antes de sair?
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button onClick={() => setPendingExit(null)} style={{ background: "#fff", color: "#1a1a1a", border: "1px solid #e2e8f0", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Cancelar</button>
          <button onClick={() => { const run = pendingExit; setPendingExit(null); run && run(); }} style={{ background: "#fff", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Sair sem salvar</button>
          <button onClick={async () => {
            const cr = cronogramas.find(x => x.id === view.id);
            if (cr) await handleSaveCronogramaNow(cr);
            const run = pendingExit; setPendingExit(null); run && run();
          }} style={{ background: "#10b981", color: "#fff", border: "none", borderRadius: 7, padding: "7px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Salvar e sair</button>
        </div>
      </Modal>
    </div>
    </ComunicacaoProvider>
  );
}


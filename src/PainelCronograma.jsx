// ─────────────────────────────────────────────────────────────────────────────
// Painel da obra embaixo do cronograma (tela cheia do micro, view `cronograma`): rolando para baixo
// do Gantt aparece o resumo da obra — planejado × realizado, fases, próximas tarefas, cliente,
// valores, itens, diário, equipes e avisos —, com atalhos para as outras telas.
//
// Tudo derivado na hora, nada gravado. As datas vêm do `macro` (início herdado já aplicado), como
// no resto do app. A curva do realizado é reconstruída dos diários aprovados: cada atividade ligada
// a uma tarefa guarda o % que ela ficou naquele dia; no ponto "hoje" vale o % atual do cronograma
// (que também pode ter sido digitado direto na grade, sem diário).
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo } from "react";
import { ehResumo, naoSeAplica, duracaoParaHoras, percentEsperadoEm, percentPonderado, situacaoTarefa, SITUACAO_ROTULO, TOLERANCIA_ATRASO, terminoProjetado, diasUteisEntre, MESES_ABBR } from "./cronograma";
import { diariosPendentes } from "./planejamento";
import { comprasTotais, saldoPrevisto } from "./ComprasObra";
import { finObra, itemPercentual, ETAPAS } from "./calculos";
import { avisosDaObra, AREAS, PESO_NIVEL } from "./avisos";
import { Dinheiro, useSigilo } from "./Sigilo";
import { vencidoDoResumo } from "./recebimentos";
import { RAMPA, NEUTRO } from "./graficos";

const BRAND = "#ED5454";
const TX = "#1e293b", TX2 = "#64748b", BORDA = "#e2e8f0";
const COR_PLAN = "#94a3b8", COR_REAL = "#2563eb";
const p2 = n => String(n).padStart(2, "0");
const fmtD = d => d ? `${p2(d.getDate())}/${MESES_ABBR[d.getMonth()]}/${String(d.getFullYear()).slice(2)}` : "—";
const fmtCurto = d => d ? `${p2(d.getDate())}/${MESES_ABBR[d.getMonth()]}` : "—";
const fmtISO = s => { if (!s) return "—"; const [y, m, d] = s.slice(0, 10).split("-"); return `${d}/${m}/${y}`; };
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const fimDoDia = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d, 23, 59); };

// ── modelo ───────────────────────────────────────────────────────────────────
function etapaFeita(etapas, e) {
  const v = (etapas || {})[e];
  return typeof v === "boolean" ? v : !!(v && v.feito);
}
const ESTAGIOS = [
  { k: "", rotulo: "Aguardando medição", cor: NEUTRO },
  { k: "Conf. Medidas", rotulo: "Medido", cor: RAMPA[0] },
  { k: "Produção", rotulo: "Produzido", cor: RAMPA[1] },
  { k: "Instalação", rotulo: "Instalado", cor: RAMPA[3] },
  { k: "Acabamentos", rotulo: "Concluído", cor: "#16a34a" },
];

export function derivarPainel({ cronograma, macro, diarios, obraId, agora = new Date() }) {
  const m = macro?.mapa?.[cronograma.id] || {};
  const sched = m.sched || {};
  const cfg = m.config;
  const tasks = cronograma.tasks || [];
  const folhas = [];
  tasks.forEach((t, i) => {
    if (ehResumo(tasks, i) || naoSeAplica(t)) return;
    const s = sched[t.id];
    if (s?.inicio) folhas.push({ t, i, inicio: s.inicio, termino: s.termino });
  });
  if (!folhas.length || !cfg) return { vazio: true };

  const peso = f => duracaoParaHoras(f.t, cfg);
  const pesoTot = folhas.reduce((a, f) => a + peso(f), 0) || 1;
  const planejadoEm = q => folhas.reduce((a, f) => a + peso(f) * percentEsperadoEm(f.inicio, f.termino, q, cfg), 0) / pesoTot;
  const realHoje = percentPonderado(folhas.map(f => f.t), cfg);
  const planejadoHoje = Math.round(planejadoEm(agora));

  const ini = folhas.reduce((a, f) => !a || f.inicio < a ? f.inicio : a, null);
  const termino = folhas.reduce((a, f) => !a || f.termino > a ? f.termino : a, null);
  let projetado = termino;
  const situacao = {};
  const atrasadas = [];
  for (const f of folhas) {
    const sit = situacaoTarefa(f.t.percent, f.inicio, f.termino, agora, cfg);
    situacao[f.t.id] = sit;
    if (sit === "atrasada") atrasadas.push(f);
    const p = terminoProjetado(f.t, f, agora, cfg);
    if (p && p > projetado) projetado = p;
  }
  const atrasoDias = projetado > termino ? Math.ceil(diasUteisEntre(termino, projetado, cfg)) : 0;
  const diasRestantes = agora < termino ? Math.ceil(diasUteisEntre(agora > ini ? agora : ini, termino, cfg)) : 0;

  // Realizado ao longo do tempo, pelos diários aprovados (rascunho não vale; diário antigo sem status conta).
  const eventos = [];
  for (const d of diarios || []) {
    if (d.obraId !== obraId || d.status === "rascunho") continue;
    for (const a of d.atividades || []) {
      if (a.cronoId !== cronograma.id || a.taskId == null || !Number.isFinite(a.percent)) continue;
      eventos.push({ dia: d.dia, taskId: a.taskId, percent: a.percent });
    }
  }
  eventos.sort((a, b) => a.dia.localeCompare(b.dia));
  const atual = {};
  const real = [];
  const hoje = hojeISO();
  if (agora > ini) real.push({ q: ini, v: 0 });
  for (const dia of [...new Set(eventos.map(e => e.dia))]) {
    if (dia >= hoje) continue;
    for (const e of eventos) if (e.dia === dia) atual[e.taskId] = e.percent;
    const q = fimDoDia(dia);
    if (q < ini) continue;
    const v = folhas.reduce((a, f) => a + peso(f) * (Number(atual[f.t.id]) || 0), 0) / pesoTot;
    real.push({ q, v, diario: true });
  }
  if (agora > ini) real.push({ q: agora, v: realHoje, hoje: true });

  const fim = projetado > termino ? projetado : termino;
  const N = 48, plano = [];
  for (let k = 0; k <= N; k++) {
    const q = new Date(ini.getTime() + (fim - ini) * k / N);
    plano.push({ q, v: planejadoEm(q) });
  }

  // Fases: os grupos de cima. Com uma raiz só (o nome da obra, no modelo), são os filhos dela.
  const raizes = tasks.map((t, i) => ({ t, i })).filter(x => x.t.nivel === Math.min(...tasks.map(t => t.nivel)));
  let nivelFase = raizes[0]?.t.nivel ?? 0;
  if (raizes.length === 1 && ehResumo(tasks, raizes[0].i)) nivelFase += 1;
  const fases = [];
  tasks.forEach((t, i) => {
    if (t.nivel !== nivelFase || naoSeAplica(t)) return;
    const dentro = new Set([i]);
    for (let j = i + 1; j < tasks.length && tasks[j].nivel > t.nivel; j++) dentro.add(j);
    const fs = folhas.filter(f => dentro.has(f.i));
    if (!fs.length) return;
    const pt = fs.reduce((a, f) => a + peso(f), 0) || 1;
    fases.push({
      nome: t.nome || "—",
      planejado: Math.round(fs.reduce((a, f) => a + peso(f) * percentEsperadoEm(f.inicio, f.termino, agora, cfg), 0) / pt),
      real: percentPonderado(fs.map(f => f.t), cfg),
      inicio: fs.reduce((a, f) => !a || f.inicio < a ? f.inicio : a, null),
      termino: fs.reduce((a, f) => !a || f.termino > a ? f.termino : a, null),
    });
  });

  const em14 = new Date(agora.getTime() + 14 * 86400000);
  const proximas = folhas
    .filter(f => (Number(f.t.percent) || 0) < 100 && f.inicio <= em14 && f.termino >= agora)
    .sort((a, b) => a.inicio - b.inicio);

  // Equipes deste cronograma: tarefas e dias úteis ainda por fazer.
  const porEquipe = {};
  for (const f of folhas) {
    if (!f.t.equipeId) continue;
    const e = porEquipe[f.t.equipeId] || (porEquipe[f.t.equipeId] = { tarefas: 0, abertas: 0, horas: 0, proxima: null });
    e.tarefas += 1;
    if ((Number(f.t.percent) || 0) < 100) {
      e.abertas += 1;
      e.horas += peso(f) * (100 - (Number(f.t.percent) || 0)) / 100;
      if (f.termino >= agora && (!e.proxima || f.inicio < e.proxima.inicio)) e.proxima = f;
    }
  }
  const semEquipe = folhas.filter(f => !f.t.equipeId && (Number(f.t.percent) || 0) < 100).length;

  return {
    cfg, ini, termino, projetado, atrasoDias, diasRestantes, realHoje, planejadoHoje,
    plano, real, nDiarios: new Set(eventos.map(e => e.dia)).size,
    fases, proximas, atrasadas, situacao, porEquipe, semEquipe,
    nTarefas: folhas.length, concluidas: folhas.filter(f => (Number(f.t.percent) || 0) >= 100).length,
  };
}

// ── peças visuais ────────────────────────────────────────────────────────────
function Cartao({ titulo, acao, children, largo, sub }) {
  return (
    <section style={{ background: "#fff", border: `1px solid ${BORDA}`, borderRadius: 12, padding: "14px 16px", gridColumn: largo ? "1 / -1" : "auto", minWidth: 0 }}>
      {(titulo || acao) && (
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 10 }}>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: TX }}>{titulo}</h3>
          {sub && <span style={{ fontSize: 11.5, color: TX2 }}>{sub}</span>}
          {acao && <span style={{ marginLeft: "auto" }}>{acao}</span>}
        </div>
      )}
      {children}
    </section>
  );
}
function Kpi({ rotulo, valor, sub, cor = BORDA, alerta }) {
  return (
    <div style={{ background: "#fff", border: `1px solid ${BORDA}`, borderLeft: `4px solid ${cor}`, borderRadius: 10, padding: "9px 12px", minWidth: 0 }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: TX2, textTransform: "uppercase", letterSpacing: 0.3 }}>{rotulo}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color: alerta ? "#b91c1c" : TX, lineHeight: 1.25, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{valor}</div>
      {sub && <div style={{ fontSize: 11, color: alerta ? "#b91c1c" : TX2, marginTop: 1 }}>{sub}</div>}
    </div>
  );
}
const linkBtn = { border: "none", background: "transparent", color: "#2563eb", fontWeight: 700, fontSize: 12, cursor: "pointer", padding: 0 };
function Atalho({ icone, rotulo, onClick, destaque, title }) {
  return (
    <button onClick={onClick} title={title}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, background: destaque ? "#fef2f2" : "#fff", color: destaque ? "#b91c1c" : TX, border: `1px solid ${destaque ? "#fecaca" : BORDA}`, borderRadius: 9, padding: "8px 12px", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }}>
      <span aria-hidden>{icone}</span>{rotulo}
    </button>
  );
}
function Linha({ rotulo, children }) {
  return (
    <div style={{ display: "flex", gap: 10, fontSize: 12.5, padding: "4px 0", borderBottom: "1px solid #f1f5f9" }}>
      <span style={{ width: 120, flexShrink: 0, color: TX2 }}>{rotulo}</span>
      <span style={{ flex: 1, minWidth: 0, color: TX, fontWeight: 600, overflowWrap: "anywhere" }}>{children || <span style={{ color: "#cbd5e1" }}>—</span>}</span>
    </div>
  );
}
function Pilula({ sit }) {
  const r = SITUACAO_ROTULO[sit]; if (!r) return null;
  return <span style={{ fontSize: 10.5, fontWeight: 800, color: r.cor, background: r.cor + "14", border: `1px solid ${r.cor}44`, borderRadius: 999, padding: "1px 7px", whiteSpace: "nowrap" }}>{r.rotulo}</span>;
}

// Curva S: planejado (linha cinza) × realizado (azul, pelos diários aprovados até o ponto de hoje).
function CurvaPlanejadoRealizado({ der }) {
  const W = 720, H = 230, E = 40, D = 14, T = 14, B = 30;
  const ini = der.plano[0].q, fim = der.plano[der.plano.length - 1].q;
  const span = Math.max(1, fim - ini);
  const x = q => E + Math.max(0, Math.min(1, (q - ini) / span)) * (W - E - D);
  const y = v => T + (1 - v / 100) * (H - T - B);
  const caminho = pts => pts.map((p, i) => `${i ? "L" : "M"}${x(p.q).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  const agora = new Date();
  const hojeDentro = agora >= ini && agora <= fim;
  const xh = x(agora);
  const marcas = [0, 0.25, 0.5, 0.75, 1].map(f => new Date(ini.getTime() + span * f));
  const area = der.plano.length ? `${caminho(der.plano)}L${x(fim)},${y(0)}L${x(ini)},${y(0)}Z` : "";
  const ultimo = der.real[der.real.length - 1];
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block" }} role="img"
        aria-label={`Planejado para hoje ${der.planejadoHoje}%, realizado ${der.realHoje}%`}>
        {[0, 25, 50, 75, 100].map(v => (
          <g key={v}>
            <line x1={E} x2={W - D} y1={y(v)} y2={y(v)} stroke="#eef2f6" />
            <text x={E - 6} y={y(v) + 3.5} textAnchor="end" fontSize="11" fill={TX2}>{v}%</text>
          </g>
        ))}
        {marcas.map((q, i) => (
          <text key={i} x={x(q)} y={H - 10} textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"} fontSize="11" fill={TX2}>{fmtCurto(q)}</text>
        ))}
        {der.projetado > der.termino && (
          <g>
            <rect x={x(der.termino)} y={T} width={Math.max(0, x(der.projetado) - x(der.termino))} height={H - T - B} fill="#fef2f2" />
            <text x={x(der.termino) + 4} y={T + 10} fontSize="10" fill="#b91c1c" fontWeight="700">atraso projetado</text>
          </g>
        )}
        <path d={area} fill="#f1f5f9" />
        <path d={caminho(der.plano)} fill="none" stroke={COR_PLAN} strokeWidth="2.5" strokeLinejoin="round">
          <title>Planejado</title>
        </path>
        {hojeDentro && <line x1={xh} x2={xh} y1={T} y2={H - B} stroke={TX} strokeDasharray="3 3" />}
        {hojeDentro && <text x={xh + (xh > W / 2 ? -5 : 5)} y={T + 10} textAnchor={xh > W / 2 ? "end" : "start"} fontSize="10.5" fontWeight="700" fill={TX}>hoje</text>}
        {der.real.length > 1 && <path d={caminho(der.real)} fill="none" stroke={COR_REAL} strokeWidth="2.5" strokeLinejoin="round" />}
        {der.real.filter(p => p.diario).map((p, i) => (
          <circle key={i} cx={x(p.q)} cy={y(p.v)} r="3" fill={COR_REAL}><title>{`${fmtD(p.q)}: ${Math.round(p.v)}% (diário aprovado)`}</title></circle>
        ))}
        {ultimo && <circle cx={x(ultimo.q)} cy={y(ultimo.v)} r="6" fill={COR_REAL} stroke="#fff" strokeWidth="2"><title>{`Hoje: ${der.realHoje}%`}</title></circle>}
      </svg>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12, color: "#475569", marginTop: 4 }}>
        <span><span style={{ display: "inline-block", width: 16, height: 3, background: COR_PLAN, marginRight: 6, verticalAlign: 3 }} />Planejado (hoje {der.planejadoHoje}%)</span>
        <span><span style={{ display: "inline-block", width: 16, height: 3, background: COR_REAL, marginRight: 6, verticalAlign: 3 }} />Realizado (hoje {der.realHoje}%)</span>
        <span style={{ color: TX2 }}>
          {der.nDiarios ? `Realizado pelos ${der.nDiarios} diário(s) aprovado(s); o ponto de hoje é o % atual do cronograma.`
            : "Sem diário aprovado com tarefa deste cronograma: a linha do realizado vai direto ao % atual."}
        </span>
      </div>
    </div>
  );
}

// Uma linha por fase: barra cinza = devia estar, azul = está.
function Fases({ fases }) {
  if (!fases.length) return <div style={{ fontSize: 12.5, color: TX2 }}>O cronograma ainda não tem grupos.</div>;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {fases.map((f, i) => {
        const atras = f.real + TOLERANCIA_ATRASO < f.planejado;
        return (
          <div key={i}>
            <div style={{ display: "flex", gap: 8, alignItems: "baseline", fontSize: 12.5 }}>
              <b style={{ color: TX, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.nome}</b>
              <span style={{ color: TX2, fontSize: 11 }}>{fmtCurto(f.inicio)} → {fmtCurto(f.termino)}</span>
              <span style={{ fontWeight: 800, color: atras ? "#b91c1c" : TX, minWidth: 92, textAlign: "right" }}>{f.real}% <span style={{ color: TX2, fontWeight: 600 }}>/ {f.planejado}%</span></span>
            </div>
            <div style={{ position: "relative", height: 14, marginTop: 4, background: "#f1f5f9", borderRadius: 4 }}>
              <div title={`Planejado para hoje: ${f.planejado}%`} style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${f.planejado}%`, background: "#cbd5e1", borderRadius: 4 }} />
              <div title={`Realizado: ${f.real}%`} style={{ position: "absolute", left: 0, top: 3, bottom: 3, width: `${f.real}%`, background: atras ? "#dc2626" : COR_REAL, borderRadius: 3 }} />
            </div>
          </div>
        );
      })}
      <div style={{ fontSize: 11, color: TX2 }}>
        <span style={{ display: "inline-block", width: 10, height: 10, background: "#cbd5e1", borderRadius: 2, marginRight: 5, verticalAlign: -1 }} />devia estar hoje
        <span style={{ display: "inline-block", width: 10, height: 10, background: COR_REAL, borderRadius: 2, margin: "0 5px 0 14px", verticalAlign: -1 }} />está
      </div>
    </div>
  );
}

function linkWhats(tel) {
  const d = (tel || "").split(/[/,;]| e /)[0].replace(/\D/g, "");
  if (d.length < 10) return null;
  return "https://wa.me/" + (d.length <= 11 ? "55" + d : d);
}
function linkMapa(end, cidade) {
  const q = [end, cidade].filter(Boolean).join(", ");
  return q ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q) : null;
}

// ── painel ───────────────────────────────────────────────────────────────────
// acoes: { abrirObra(secao?), abrirDiario(diarioId?), abrirFinanceiro(), abrirCalendario(), abrirAvisos(),
//          verComoCliente(), imprimir() } — cada uma opcional.
export default function PainelCronograma({ cronograma, obra, macro, diarios = [], equipes = [], ctxAvisos, conflitos = {}, acoes = {} }) {
  const { visivel } = useSigilo();
  const der = useMemo(() => derivarPainel({ cronograma, macro, diarios, obraId: obra?.id || null }),
    [cronograma, macro, diarios, obra?.id]);
  const avisos = useMemo(() => obra && ctxAvisos
    ? avisosDaObra(obra, ctxAvisos).sort((a, b) => PESO_NIVEL[b.nivel] - PESO_NIVEL[a.nivel]) : [], [obra, ctxAvisos]);
  const equipePorId = Object.fromEntries(equipes.map(e => [e.id, e]));
  const nChoques = Object.keys(conflitos).length;

  const grade = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(330px, 1fr))", gap: 14 };
  const titulo = (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "6px 0 12px" }}>
      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: BRAND }}>
        {obra ? `Obra #${obra.numero} — ${obra.cliente}` : "Resumo do cronograma"}
      </h2>
      {obra?.status && <span style={{ fontSize: 11.5, fontWeight: 800, color: "#334155", background: "#f1f5f9", border: `1px solid ${BORDA}`, borderRadius: 999, padding: "2px 10px" }}>{obra.status}</span>}
    </div>
  );

  // ── atalhos ──
  const pend = obra ? diariosPendentes(obra.id, ctxAvisos?.agenda || [], diarios, hojeISO()) : null;
  const nPend = pend ? pend.semRegistro.length + pend.rascunhos.length : 0;
  const criticos = avisos.filter(a => a.nivel === "erro").length;
  const atalhos = (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
      {obra && acoes.abrirObra && <Atalho icone="📁" rotulo="Abrir a obra" onClick={() => acoes.abrirObra()} />}
      {obra && acoes.abrirDiario && <Atalho icone="📓" rotulo={nPend ? `Diário de obra · ${nPend} pendente(s)` : "Diário de obra"} destaque={nPend > 0} onClick={() => acoes.abrirDiario()} />}
      {obra && acoes.abrirObra && <Atalho icone="🛒" rotulo="Compras" onClick={() => acoes.abrirObra("compras")} />}
      {obra && acoes.abrirFinanceiro && <Atalho icone="💰" rotulo="Financeiro" onClick={acoes.abrirFinanceiro} />}
      {obra && acoes.abrirObra && <Atalho icone="📎" rotulo="Anexos" onClick={() => acoes.abrirObra("anexos")} />}
      {acoes.abrirCalendario && <Atalho icone="📅" rotulo="Calendário" onClick={acoes.abrirCalendario} />}
      {obra && acoes.abrirAvisos && <Atalho icone="⚠" rotulo={`Avisos${avisos.length ? ` · ${avisos.length}` : ""}`} destaque={criticos > 0} onClick={acoes.abrirAvisos} />}
      {obra && acoes.verComoCliente && <Atalho icone="🌐" rotulo="Ver como o cliente" onClick={acoes.verComoCliente} />}
      {acoes.imprimir && <Atalho icone="🖨️" rotulo="Imprimir cronograma" onClick={acoes.imprimir} />}
    </div>
  );

  // ── andamento ──
  const andamento = der.vazio ? (
    <Cartao titulo="Andamento" largo>
      <div style={{ fontSize: 13, color: TX2 }}>O cronograma ainda não tem tarefas com data — monte as tarefas acima para ver o planejado × realizado.</div>
    </Cartao>
  ) : (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginBottom: 14 }}>
        <Kpi rotulo="Realizado" valor={`${der.realHoje}%`} cor={COR_REAL} sub={`${der.concluidas} de ${der.nTarefas} tarefas concluídas`} />
        <Kpi rotulo="Planejado p/ hoje" valor={`${der.planejadoHoje}%`} cor={COR_PLAN}
          sub={(() => { const d = der.realHoje - der.planejadoHoje; return d === 0 ? "no ritmo" : `${d > 0 ? "+" : ""}${d} pontos ${d > 0 ? "à frente" : "atrás"}`; })()}
          alerta={der.realHoje + TOLERANCIA_ATRASO < der.planejadoHoje} />
        <Kpi rotulo="Início" valor={fmtD(der.ini)} cor={BORDA} />
        <Kpi rotulo="Término planejado" valor={fmtD(der.termino)} cor={BORDA}
          sub={der.diasRestantes ? `faltam ${der.diasRestantes} dia(s) úteis` : der.termino < new Date() ? "prazo do cronograma já passou" : ""} />
        <Kpi rotulo="Término projetado" valor={fmtD(der.projetado)} cor={der.atrasoDias ? "#dc2626" : "#16a34a"}
          alerta={der.atrasoDias > 0} sub={der.atrasoDias ? `~${der.atrasoDias} dia(s) de atraso no ritmo atual` : "dentro do planejado"} />
        <Kpi rotulo="Tarefas atrasadas" valor={der.atrasadas.length} cor={der.atrasadas.length ? "#dc2626" : "#16a34a"} alerta={der.atrasadas.length > 0}
          sub={obra?.dataLimiteEntrega ? `limite de entrega ${fmtISO(obra.dataLimiteEntrega)}` : ""} />
      </div>
      <div style={{ ...grade, marginBottom: 14 }}>
        <Cartao titulo="Planejado × realizado" sub="curva acumulada da obra, pesada pela duração das tarefas" largo>
          <CurvaPlanejadoRealizado der={der} />
        </Cartao>
        <Cartao titulo="Por fase" sub="% hoje: realizado / planejado">
          <Fases fases={der.fases} />
        </Cartao>
        <Cartao titulo="Próximas 2 semanas" sub={`${der.proximas.length} tarefa(s)`}>
          {der.proximas.length === 0 && <div style={{ fontSize: 12.5, color: TX2 }}>Nada previsto para os próximos 14 dias.</div>}
          <div style={{ maxHeight: 260, overflowY: "auto" }}>
            {der.proximas.slice(0, 30).map(f => {
              const eq = f.t.equipeId ? equipePorId[f.t.equipeId] : null;
              return (
                <div key={f.t.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, padding: "5px 0", borderBottom: "1px solid #f1f5f9" }}>
                  <span style={{ width: 4, alignSelf: "stretch", borderRadius: 2, background: eq?.cor || "#e2e8f0", flexShrink: 0 }} title={eq ? eq.nome : "Sem equipe"} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontWeight: 600, color: TX, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.t.nome}</span>
                    <span style={{ fontSize: 11, color: TX2 }}>{fmtCurto(f.inicio)} → {fmtCurto(f.termino)}{eq ? ` · ${eq.nome}` : " · sem equipe"}{conflitos[f.t.id] ? " · ⚠ choque" : ""}</span>
                  </span>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: TX2 }}>{Math.round(Number(f.t.percent) || 0)}%</span>
                  <Pilula sit={der.situacao[f.t.id]} />
                </div>
              );
            })}
          </div>
        </Cartao>
        <Cartao titulo="Atrasadas" sub={der.atrasadas.length ? "o % está abaixo do que devia estar hoje" : ""}>
          {der.atrasadas.length === 0
            ? <div style={{ fontSize: 12.5, color: "#15803d", fontWeight: 600 }}>✓ Nenhuma tarefa atrasada.</div>
            : (
              <div style={{ maxHeight: 260, overflowY: "auto" }}>
                {der.atrasadas.map(f => (
                  <div key={f.t.id} style={{ display: "flex", gap: 8, alignItems: "baseline", fontSize: 12.5, padding: "5px 0", borderBottom: "1px solid #f1f5f9" }}>
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: TX, fontWeight: 600 }}>{f.t.nome}</span>
                    <span style={{ fontSize: 11, color: TX2 }}>até {fmtCurto(f.termino)}</span>
                    <span style={{ fontSize: 11.5, fontWeight: 800, color: "#b91c1c", whiteSpace: "nowrap" }}>
                      {Math.round(Number(f.t.percent) || 0)}% / {percentEsperadoEm(f.inicio, f.termino, new Date(), der.cfg)}%
                    </span>
                  </div>
                ))}
              </div>
            )}
        </Cartao>
      </div>
    </>
  );

  if (!obra) {
    return (
      <div style={{ padding: "18px 20px 40px", background: "#f8fafc", borderTop: `1px solid ${BORDA}` }}>
        {titulo}
        {atalhos}
        {andamento}
        <div style={{ fontSize: 12.5, color: TX2 }}>Cronograma avulso — vincule a uma obra para ver cliente, valores, itens e diário aqui.</div>
      </div>
    );
  }

  // ── cliente e obra ──
  const cad = obra.cadastro || {};
  const whats = linkWhats(cad.telefones);
  const mapa = linkMapa(cad.enderecoObra, obra.cidade);
  const cliente = (
    <Cartao titulo="Cliente e obra" acao={acoes.abrirObra && <button style={linkBtn} onClick={() => acoes.abrirObra("cadastro")}>Editar cadastro →</button>}>
      <Linha rotulo="Cliente">{obra.cliente}</Linha>
      <Linha rotulo="Obra">{obra.obra}</Linha>
      <Linha rotulo="Proposta">#{obra.numero}{obra.origemComercial ? ` · veio de ${obra.origemComercial}` : ""}</Linha>
      <Linha rotulo="Contato">{cad.contatoNome}</Linha>
      <Linha rotulo="Telefone">{cad.telefones && <>{cad.telefones}{whats && <a href={whats} target="_blank" rel="noreferrer" style={{ marginLeft: 8, color: "#16a34a", fontWeight: 700, textDecoration: "none" }}>WhatsApp ↗</a>}</>}</Linha>
      <Linha rotulo="Endereço da obra">{(cad.enderecoObra || obra.cidade) && <>{[cad.enderecoObra, obra.cidade].filter(Boolean).join(" · ")}{mapa && <a href={mapa} target="_blank" rel="noreferrer" style={{ marginLeft: 8, color: "#2563eb", fontWeight: 700, textDecoration: "none" }}>Mapa ↗</a>}</>}</Linha>
      <Linha rotulo="Vendedor">{obra.vendedor}</Linha>
      <Linha rotulo="Linha / cor / vidro">{[cad.linha, cad.cor, cad.vidro].filter(Boolean).join(" · ")}</Linha>
      <Linha rotulo="Datas">
        {[obra.dataContrato && `contrato ${fmtISO(obra.dataContrato)}`, obra.dataInicio && `início ${fmtISO(obra.dataInicio)}`, obra.dataLimiteEntrega && `entrega até ${fmtISO(obra.dataLimiteEntrega)}`].filter(Boolean).join(" · ")}
      </Linha>
      {cad.obs && <div style={{ marginTop: 8, fontSize: 12, color: "#475569", background: "#f8fafc", borderRadius: 8, padding: "8px 10px", whiteSpace: "pre-wrap" }}>{cad.obs}</div>}
    </Cartao>
  );

  // ── valores ──
  const fin = finObra(obra);
  const ct = comprasTotais(obra);
  const saldo = saldoPrevisto(ct);
  const pctRec = fin.total > 0 ? Math.min(100, Math.round(fin.recebido / fin.total * 100)) : 0;
  const { vencido } = vencidoDoResumo(obra.financeiroResumo, hojeISO());
  const valores = (
    <Cartao titulo="Valores" acao={acoes.abrirFinanceiro && <button style={linkBtn} onClick={acoes.abrirFinanceiro}>Ficha financeira →</button>}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 10 }}>
        <div><div style={{ fontSize: 10.5, color: TX2, fontWeight: 700, textTransform: "uppercase" }}>Contrato</div><div style={{ fontSize: 15, fontWeight: 800 }}><Dinheiro v={fin.total} /></div></div>
        <div><div style={{ fontSize: 10.5, color: TX2, fontWeight: 700, textTransform: "uppercase" }}>Recebido</div><div style={{ fontSize: 15, fontWeight: 800, color: "#15803d" }}><Dinheiro v={fin.recebido} /></div></div>
        <div><div style={{ fontSize: 10.5, color: TX2, fontWeight: 700, textTransform: "uppercase" }}>A receber</div><div style={{ fontSize: 15, fontWeight: 800 }}><Dinheiro v={fin.aReceber} /></div></div>
      </div>
      <div style={{ height: 10, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" }} title={visivel ? `${pctRec}% recebido` : undefined}>
        <div style={{ width: `${visivel ? pctRec : 0}%`, height: "100%", background: "#16a34a" }} />
      </div>
      <div style={{ fontSize: 11.5, color: TX2, marginTop: 4 }}>
        {visivel ? `${pctRec}% recebido` : "valores ocultos"}
        {obra.financeiroResumo?.condicao ? ` · ${obra.financeiroResumo.condicao}` : ""}
        {vencido > 0 && <b style={{ color: "#b91c1c" }}> · vencido <Dinheiro v={vencido} /></b>}
      </div>
      <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid #f1f5f9" }}>
        <div style={{ fontSize: 11, fontWeight: 800, color: TX2, textTransform: "uppercase", marginBottom: 4 }}>Compras</div>
        <Linha rotulo="Previsto">{ct.previsto > 0 ? <Dinheiro v={ct.previsto} /> : null}</Linha>
        <Linha rotulo="Já gasto"><Dinheiro v={ct.gasto} /></Linha>
        <Linha rotulo="A comprar"><Dinheiro v={ct.aComprar} /></Linha>
        {saldo != null && <Linha rotulo={saldo >= 0 ? "Economia" : "Acima do previsto"}><span style={{ color: saldo >= 0 ? "#15803d" : "#b91c1c" }}><Dinheiro v={Math.abs(saldo)} /></span></Linha>}
        {ct.aComprar > fin.aReceber && <div style={{ fontSize: 11.5, color: "#b91c1c", fontWeight: 700, marginTop: 6 }}>🚩 Falta comprar mais do que falta receber.</div>}
      </div>
    </Cartao>
  );

  // ── itens ──
  const itens = obra.itens || [];
  const porEst = Object.fromEntries(ESTAGIOS.map(e => [e.k, 0]));
  for (const it of itens) {
    let ult = "";
    for (const e of ETAPAS) if (etapaFeita(it.etapas, e)) ult = e;
    porEst[ult] += 1;
  }
  const pctItens = itens.length ? Math.round(itens.reduce((a, i) => a + itemPercentual(i), 0) / itens.length) : 0;
  const cardItens = (
    <Cartao titulo="Itens da obra" sub={itens.length ? `${itens.length} item(ns) · ${pctItens}% pelas etapas` : ""}
      acao={acoes.abrirObra && <button style={linkBtn} onClick={() => acoes.abrirObra("itens")}>Ver itens →</button>}>
      {itens.length === 0 ? <div style={{ fontSize: 12.5, color: TX2 }}>Sem itens — importe o PDF do orçamento na obra.</div> : (
        <>
          <div style={{ display: "flex", height: 16, borderRadius: 4, overflow: "hidden", gap: 2, background: "#f1f5f9" }}>
            {ESTAGIOS.filter(e => porEst[e.k] > 0).map(e => (
              <div key={e.rotulo} title={`${e.rotulo}: ${porEst[e.k]}`} style={{ width: `${porEst[e.k] / itens.length * 100}%`, background: e.cor }} />
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 12px", marginTop: 8, fontSize: 12 }}>
            {ESTAGIOS.map(e => (
              <span key={e.rotulo} style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "#475569" }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: e.cor, flexShrink: 0 }} />
                {e.rotulo}: <b style={{ color: TX }}>{porEst[e.k]}</b>
              </span>
            ))}
          </div>
          <div style={{ marginTop: 10, fontSize: 11.5, color: TX2 }}>
            Compras: <b style={{ color: TX }}>{obra.statusCompras}</b> · Fabricação: <b style={{ color: TX }}>{obra.statusFabricacao}</b> · Instalação: <b style={{ color: TX }}>{obra.statusInstalacao}</b>
          </div>
        </>
      )}
    </Cartao>
  );

  // ── diário ──
  const meus = diarios.filter(d => d.obraId === obra.id).sort((a, b) => b.dia.localeCompare(a.dia));
  const nFotos = meus.reduce((a, d) => a + (d.fotos?.length || 0), 0);
  const ocorr = meus.reduce((a, d) => a + (d.ocorrencias?.length || 0), 0);
  const cardDiario = (
    <Cartao titulo="Diário de obra" sub={`${meus.length} registro(s) · ${nFotos} foto(s) · ${ocorr} ocorrência(s)`}
      acao={acoes.abrirDiario && <button style={linkBtn} onClick={() => acoes.abrirDiario()}>Abrir diário →</button>}>
      {nPend > 0 && (
        <div onClick={() => acoes.abrirDiario?.()} style={{ cursor: acoes.abrirDiario ? "pointer" : "default", background: "#fff7ed", border: "1px solid #fed7aa", color: "#9a3412", borderRadius: 8, padding: "7px 10px", fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>
          {pend.semRegistro.length > 0 && <>{pend.semRegistro.length} dia(s) com serviço e sem registro{pend.semRegistro[0] ? ` (último ${fmtISO(pend.semRegistro[0])})` : ""}</>}
          {pend.semRegistro.length > 0 && pend.rascunhos.length > 0 && " · "}
          {pend.rascunhos.length > 0 && <>{pend.rascunhos.length} rascunho(s) para aprovar</>}
        </div>
      )}
      {meus.length === 0 && <div style={{ fontSize: 12.5, color: TX2 }}>Nenhum registro ainda.</div>}
      {meus.slice(0, 6).map(d => (
        <div key={d.id} onClick={() => acoes.abrirDiario?.(d.id)}
          style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, padding: "6px 0", borderBottom: "1px solid #f1f5f9", cursor: acoes.abrirDiario ? "pointer" : "default" }}>
          <b style={{ width: 82, color: TX }}>{fmtISO(d.dia)}</b>
          <span style={{ flex: 1, minWidth: 0, color: "#475569", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {(d.atividades || []).map(a => a.texto).filter(Boolean).slice(0, 2).join(" · ") || "—"}
          </span>
          {(d.fotos?.length || 0) > 0 && <span style={{ fontSize: 11, color: TX2 }}>📷 {d.fotos.length}</span>}
          {(d.ocorrencias?.length || 0) > 0 && <span style={{ fontSize: 11, color: "#b45309" }}>⚠ {d.ocorrencias.length}</span>}
          <span style={{ fontSize: 10.5, fontWeight: 800, borderRadius: 999, padding: "1px 7px", ...(d.status === "rascunho" ? { color: "#9a3412", background: "#ffedd5" } : { color: "#166534", background: "#dcfce7" }) }}>
            {d.status === "rascunho" ? "rascunho" : "aprovado"}
          </span>
        </div>
      ))}
    </Cartao>
  );

  // ── equipes ──
  const eqIds = der.vazio ? [] : Object.keys(der.porEquipe);
  const cardEquipes = (
    <Cartao titulo="Equipes no cronograma" sub={nChoques ? `⚠ ${nChoques} tarefa(s) com choque de agenda` : ""}
      acao={acoes.abrirCalendario && <button style={linkBtn} onClick={acoes.abrirCalendario}>Calendário →</button>}>
      {eqIds.length === 0 && <div style={{ fontSize: 12.5, color: TX2 }}>Nenhuma tarefa com equipe — escolha a equipe na coluna Equipe para os dias irem ao Calendário.</div>}
      {eqIds.map(id => {
        const e = der.porEquipe[id], eq = equipePorId[id];
        return (
          <div key={id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, padding: "6px 0", borderBottom: "1px solid #f1f5f9" }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: eq?.cor || NEUTRO, flexShrink: 0 }} />
            <b style={{ color: TX, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{eq?.nome || "equipe removida"}</b>
            <span style={{ flex: 1, fontSize: 11.5, color: TX2 }}>
              {e.abertas}/{e.tarefas} tarefa(s) em aberto · ~{Math.ceil(e.horas / (der.cfg.horasDia || 9))} dia(s) de trabalho
            </span>
            {e.proxima && <span style={{ fontSize: 11, color: TX2, whiteSpace: "nowrap" }}>próx. {fmtCurto(e.proxima.inicio)}</span>}
          </div>
        );
      })}
      {!der.vazio && der.semEquipe > 0 && <div style={{ fontSize: 11.5, color: "#b45309", marginTop: 6 }}>{der.semEquipe} tarefa(s) em aberto sem equipe — não vão ao Calendário nem pedem diário.</div>}
    </Cartao>
  );

  // ── avisos ──
  const rotuloArea = Object.fromEntries(AREAS.map(a => [a.k, a.rotulo]));
  const corNivel = { erro: "#dc2626", atencao: "#d97706", info: "#64748b" };
  const cardAvisos = (
    <Cartao titulo="Avisos da obra" sub={avisos.length ? `${avisos.length} pendência(s)` : ""}
      acao={acoes.abrirAvisos && <button style={linkBtn} onClick={acoes.abrirAvisos}>Central de avisos →</button>}>
      {avisos.length === 0 && <div style={{ fontSize: 12.5, color: "#15803d", fontWeight: 600 }}>✓ Nada pendente.</div>}
      <div style={{ maxHeight: 260, overflowY: "auto" }}>
        {avisos.map((a, i) => {
          const secao = AREAS.find(x => x.k === a.area)?.secao;
          return (
            <div key={i} onClick={() => secao && acoes.abrirObra?.(secao)}
              style={{ display: "flex", gap: 8, alignItems: "baseline", fontSize: 12.5, padding: "5px 0", borderBottom: "1px solid #f1f5f9", cursor: secao && acoes.abrirObra ? "pointer" : "default" }}>
              <span style={{ width: 8, height: 8, borderRadius: 999, background: corNivel[a.nivel], flexShrink: 0, alignSelf: "center" }} />
              <span style={{ fontSize: 10.5, fontWeight: 800, color: TX2, textTransform: "uppercase", width: 78, flexShrink: 0 }}>{rotuloArea[a.area] || a.area}</span>
              <span style={{ flex: 1, color: TX }}>{a.texto}</span>
            </div>
          );
        })}
      </div>
    </Cartao>
  );

  return (
    <div style={{ padding: "18px 20px 40px", background: "#f8fafc", borderTop: `1px solid ${BORDA}` }}>
      {titulo}
      {atalhos}
      {andamento}
      <div style={grade}>
        {cliente}
        {valores}
        {cardItens}
        {cardDiario}
        {cardEquipes}
        {cardAvisos}
      </div>
    </div>
  );
}

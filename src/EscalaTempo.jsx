// ─────────────────────────────────────────────────────────────────────────────
// Linha do tempo com zoom dos dois Gantt (macro e micro): de ano até hora.
//
// O zoom é uma escala contínua em px por dia (`NIVEIS`); os nomes Ano/Mês/Semana/Dia/Hora são só
// atalhos para alguns desses níveis. O cabeçalho troca de unidade sozinho conforme a escala
// (ano/mês → mês/semana → mês/dia → dia/hora), e o fundo (fim de semana, fora do expediente) só
// desenha o trecho visível: em "hora", um cronograma de 6 meses tem centenas de milhares de px.
//
// Ctrl + roda do mouse (e a pinça do touchpad, que chega como ctrl+wheel) dá zoom mantendo a data
// sob o ponteiro no lugar; os botões dão zoom mantendo o centro da tela. A escala escolhida é
// lembrada por navegador, uma chave por tela.
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MESES_ABBR, ehDiaUtil } from "./cronograma";

export const DIA_MS = 86400000;
export const NIVEIS = [0.5, 1, 2, 3.5, 6, 9, 12, 18, 26, 40, 60, 90, 140, 240, 480, 960];
export const ATALHOS = [
  { rotulo: "Ano", px: 1 },
  { rotulo: "Mês", px: 3.5 },
  { rotulo: "Semana", px: 12 },
  { rotulo: "Dia", px: 40 },
  { rotulo: "Hora", px: 480 },
];
const DOW3 = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MES1 = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const p2 = n => String(n).padStart(2, "0");

function lerPx(chave, padrao) {
  try { const v = Number(localStorage.getItem(chave)); if (NIVEIS.includes(v)) return v; } catch { /* sem storage */ }
  return padrao;
}
function gravarPx(chave, v) { try { localStorage.setItem(chave, String(v)); } catch { /* sem storage */ } }
export function nivelVizinho(px, dir) {
  const i = NIVEIS.findIndex(n => n >= px - 1e-9);
  const atual = i < 0 ? NIVEIS.length - 1 : i;
  return NIVEIS[Math.max(0, Math.min(NIVEIS.length - 1, atual + dir))];
}
// Atalho que melhor descreve a escala atual (o mais próximo em escala logarítmica).
export function atalhoAtual(px) {
  let melhor = ATALHOS[0], dist = Infinity;
  for (const a of ATALHOS) { const d = Math.abs(Math.log(px) - Math.log(a.px)); if (d < dist) { dist = d; melhor = a; } }
  return melhor.rotulo;
}

// Estado do zoom + o contêiner que rola na horizontal. `offsetX` = largura da grade que fica à
// esquerda da linha do tempo dentro do mesmo contêiner (rola junto). Devolve a `janela` visível
// em coordenadas da linha do tempo, para os componentes abaixo só desenharem o que aparece.
export function useEscalaTempo({ chave, padrao, offsetX = 0 }) {
  const ref = useRef(null);
  const [px, setPxState] = useState(() => lerPx(chave, padrao));
  const [janela, setJanela] = useState({ x0: 0, x1: 1600, largura: 1600 });
  const ancora = useRef(null);
  const pxRef = useRef(px); pxRef.current = px;
  const offRef = useRef(offsetX); offRef.current = offsetX;

  const medir = useCallback(() => {
    const el = ref.current; if (!el) return;
    const x0 = el.scrollLeft - offRef.current;
    setJanela(j => {
      const n = { x0, x1: x0 + el.clientWidth, largura: Math.max(200, el.clientWidth - offRef.current) };
      return Math.abs(j.x0 - n.x0) < 1 && Math.abs(j.x1 - n.x1) < 1 && j.largura === n.largura ? j : n;
    });
  }, []);

  // telaX: posição (px a partir da borda esquerda do contêiner) que deve continuar na mesma data.
  const zoomPara = useCallback((novo, telaX) => {
    const el = ref.current;
    if (novo === pxRef.current) return;
    if (el) {
      const off = offRef.current;
      const tx = telaX ?? (off + (el.clientWidth - off) / 2);
      ancora.current = { dias: (el.scrollLeft + tx - off) / pxRef.current, telaX: tx };
    }
    setPxState(novo); gravarPx(chave, novo);
  }, [chave]);

  useLayoutEffect(() => {
    const el = ref.current, a = ancora.current;
    if (el && a) { el.scrollLeft = Math.max(0, a.dias * px + offRef.current - a.telaX); ancora.current = null; }
    medir();
  }, [px, medir]);

  // A roda precisa de listener não-passivo para o preventDefault (o onWheel do React é passivo).
  // Ligado por callback ref: o contêiner pode nascer depois (macro vazio) ou trocar de nó.
  const [noEl, setNoEl] = useState(null);
  const refCb = useCallback(el => { ref.current = el; setNoEl(el); }, []);
  useEffect(() => {
    const el = noEl; if (!el) return;
    let raf = 0;
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(medir); };
    const onWheel = e => {
      if (!e.ctrlKey && !e.metaKey) return;
      // Sempre segura o Ctrl + roda dentro do Gantt, inclusive em cima da grade e no limite do zoom:
      // ao afastar, a rolagem volta para o começo e a grade passa a ficar sob o ponteiro — deixar o
      // navegador tratar ali fazia o zoom pular para a página inteira. Na grade, a âncora é o início
      // da linha do tempo.
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const telaX = Math.max(offRef.current - el.scrollLeft, e.clientX - r.left);
      zoomPara(nivelVizinho(pxRef.current, e.deltaY < 0 ? 1 : -1), telaX);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(medir) : null;
    ro?.observe(el);
    medir();
    return () => { el.removeEventListener("scroll", onScroll); el.removeEventListener("wheel", onWheel); ro?.disconnect(); cancelAnimationFrame(raf); };
  }, [noEl, medir, zoomPara]);

  // Rola para deixar `dias` (a partir do início da linha do tempo) a 1/3 da área visível.
  const irPara = useCallback(dias => {
    const el = ref.current; if (!el) return;
    const off = offRef.current;
    el.scrollLeft = Math.max(0, dias * pxRef.current + off - off - (el.clientWidth - off) / 3);
  }, []);

  return { ref: refCb, px, zoomPara, janela, irPara, mais: () => zoomPara(nivelVizinho(px, 1)), menos: () => zoomPara(nivelVizinho(px, -1)) };
}

// Barra de controle: − Ano Mês Semana Dia Hora + · Hoje
export function ControleZoom({ escala, onHoje }) {
  const atual = atalhoAtual(escala.px);
  const b = { background: "#fff", color: "#1a1a1a", border: "none", padding: "5px 8px", fontWeight: 700, fontSize: 11.5, cursor: "pointer" };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span title="Zoom da linha do tempo — também com Ctrl + roda do mouse sobre as datas"
        style={{ display: "inline-flex", border: "1px solid #e2e8f0", borderRadius: 7, overflow: "hidden", background: "#fff" }}>
        <button onClick={escala.menos} disabled={escala.px <= NIVEIS[0]} style={{ ...b, borderRight: "1px solid #e2e8f0", opacity: escala.px <= NIVEIS[0] ? 0.4 : 1 }} title="Afastar (ver mais tempo)">−</button>
        {ATALHOS.map(a => (
          <button key={a.rotulo} onClick={() => escala.zoomPara(a.px)}
            style={{ ...b, background: atual === a.rotulo ? "#1a1a1a" : "#fff", color: atual === a.rotulo ? "#fff" : "#475569" }}>{a.rotulo}</button>
        ))}
        <button onClick={escala.mais} disabled={escala.px >= NIVEIS[NIVEIS.length - 1]} style={{ ...b, borderLeft: "1px solid #e2e8f0", opacity: escala.px >= NIVEIS[NIVEIS.length - 1] ? 0.4 : 1 }} title="Aproximar (ver mais detalhe)">+</button>
      </span>
      {onHoje && <button onClick={onHoje} style={{ ...b, border: "1px solid #e2e8f0", borderRadius: 7 }} title="Rolar até hoje">Hoje</button>}
    </span>
  );
}

// ── divisões da escala ──
// Devolve [{t (Date), x, w, rotulo}] de uma unidade, só dentro de [x0, x1] (coordenadas da linha do tempo).
function inicioDe(unid, d) {
  if (unid === "ano") return new Date(d.getFullYear(), 0, 1);
  if (unid === "mes") return new Date(d.getFullYear(), d.getMonth(), 1);
  if (unid === "semana") { const s = new Date(d.getFullYear(), d.getMonth(), d.getDate()); const dow = (s.getDay() + 6) % 7; s.setDate(s.getDate() - dow); return s; }
  if (unid === "dia") return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const passo = Number(unid.slice(1)); // "h3" = blocos de 3 h
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(d.getHours() / passo) * passo);
}
function proximo(unid, d) {
  if (unid === "ano") return new Date(d.getFullYear() + 1, 0, 1);
  if (unid === "mes") return new Date(d.getFullYear(), d.getMonth() + 1, 1);
  if (unid === "semana") return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7);
  if (unid === "dia") return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + Number(unid.slice(1)));
}
function divisoes(unid, tStart, px, x0, x1, rotular) {
  const out = [];
  const x = t => ((t - tStart) / DIA_MS) * px;
  let t = inicioDe(unid, new Date(tStart.getTime() + Math.max(0, x0) / px * DIA_MS));
  for (let guarda = 0; guarda < 2000; guarda++) {
    const n = proximo(unid, t);
    const xa = x(t), xb = x(n);
    if (xa > x1) break;
    if (xb >= x0) out.push({ t, x: xa, w: xb - xa, rotulo: rotular(t, xb - xa) });
    t = n;
  }
  return out;
}

// Qual par de unidades (de cima / de baixo) usar em cada escala.
function unidades(px) {
  if (px < 1.5) return ["ano", "mes"];
  if (px < 6) return ["ano", "mes"];
  if (px < 18) return ["mes", "semana"];
  if (px < 140) return ["mes", "dia"];
  const pxHora = px / 24;
  return ["dia", pxHora >= 30 ? "h1" : pxHora >= 14 ? "h2" : pxHora >= 9 ? "h3" : "h6"];
}
function rotuloDe(unid, t, w, px) {
  if (unid === "ano") return String(t.getFullYear());
  if (unid === "mes") {
    if (w < 22) return MES1[t.getMonth()];
    if (px < 6) return MESES_ABBR[t.getMonth()];
    return `${MESES_ABBR[t.getMonth()]} ${t.getFullYear()}`;
  }
  if (unid === "semana") return w >= 50 ? `${p2(t.getDate())}/${MESES_ABBR[t.getMonth()]}` : p2(t.getDate());
  if (unid === "dia") {
    if (px >= 140) return `${DOW3[t.getDay()]} ${p2(t.getDate())}/${MESES_ABBR[t.getMonth()]}/${String(t.getFullYear()).slice(2)}`;
    if (w >= 46) return `${DOW3[t.getDay()].slice(0, 3)} ${p2(t.getDate())}`;
    return p2(t.getDate());
  }
  return `${p2(t.getHours())}h`;
}

const MARGEM = 300; // desenha um pouco além da tela, para a rolagem não mostrar o buraco

// Cabeçalho de duas faixas (unidade maior em cima, menor embaixo). Altura = 2 linhas da grade.
export function CabecalhoTempo({ tStart, px, largura, janela, altura, cfg }) {
  const [cima, baixo] = unidades(px);
  const x0 = janela.x0 - MARGEM, x1 = Math.min(largura, janela.x1 + MARGEM);
  const sup = divisoes(cima, tStart, px, x0, x1, (t, w) => rotuloDe(cima, t, w, px));
  const inf = divisoes(baixo, tStart, px, x0, x1, (t, w) => rotuloDe(baixo, t, w, px));
  const meio = altura / 2;
  const fora = baixo === "dia" ? t => !ehDiaUtil(t, cfg) : () => false;
  return (
    <div style={{ height: altura, position: "relative", background: "#1a1a1a", color: "#fff", width: largura, overflow: "hidden" }}>
      {sup.map(s => (
        <div key={"s" + s.x} style={{ position: "absolute", left: s.x, top: 0, width: s.w, height: meio, borderLeft: "1px solid #4b5563", boxSizing: "border-box", overflow: "hidden" }}>
          {/* rótulo grudado na borda esquerda visível, para não sumir quando o mês começa fora da tela
              (o overflow corta o que não cabe no pedaço que sobrou dele) */}
          <div style={{ position: "absolute", top: 5, left: Math.max(4, Math.min(Math.max(0, janela.x0) - s.x + 4, s.w - 34)), fontSize: 10.5, fontWeight: 700, whiteSpace: "nowrap", color: "#cbd5e1" }}>{s.rotulo}</div>
        </div>
      ))}
      <div style={{ position: "absolute", left: 0, right: 0, top: meio, height: 1, background: "#333" }} />
      {inf.map(s => (
        <div key={"i" + s.x} title={baixo === "dia" ? `${DOW3[s.t.getDay()]} ${p2(s.t.getDate())}/${p2(s.t.getMonth() + 1)}/${s.t.getFullYear()}` : undefined}
          style={{ position: "absolute", left: s.x, top: meio, width: s.w, height: meio, borderLeft: "1px solid #333", boxSizing: "border-box", overflow: "hidden" }}>
          {s.w >= 9 && (
            <div style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: s.w < 16 ? 8.5 : 9.5, whiteSpace: "nowrap", color: fora(s.t) ? "#6b7280" : "#cbd5e1" }}>{s.rotulo}</div>
          )}
        </div>
      ))}
    </div>
  );
}

// Fundo do corpo: dias não úteis sombreados; em escala de hora, também o que fica fora do
// expediente. Mais as linhas verticais da unidade de baixo do cabeçalho.
export function FundoTempo({ tStart, px, largura, altura, janela, cfg }) {
  const x0 = janela.x0 - MARGEM, x1 = Math.min(largura, janela.x1 + MARGEM);
  const [, baixo] = unidades(px);
  const linhas = px >= 6 ? divisoes(baixo, tStart, px, x0, x1, () => "") : divisoes("mes", tStart, px, x0, x1, () => "");
  const rects = [];
  if (px >= 2) {
    const [eh, em] = (cfg.expediente?.[0] || "08:00").split(":").map(Number);
    const [sh, sm] = (cfg.expediente?.[1] || "18:00").split(":").map(Number);
    const ini = (eh + (em || 0) / 60) / 24, fim = (sh + (sm || 0) / 60) / 24;
    for (const d of divisoes("dia", tStart, px, x0, x1, () => "")) {
      if (!ehDiaUtil(d.t, cfg)) rects.push(<rect key={"d" + d.x} x={d.x} y={0} width={d.w} height={altura} fill="#f1f5f9" />);
      else if (px >= 140) {
        rects.push(<rect key={"a" + d.x} x={d.x} y={0} width={d.w * ini} height={altura} fill="#f8fafc" />);
        rects.push(<rect key={"b" + d.x} x={d.x + d.w * fim} y={0} width={d.w * (1 - fim)} height={altura} fill="#f8fafc" />);
      }
    }
  }
  return (
    <svg style={{ position: "absolute", top: 0, left: 0, width: largura, height: altura, pointerEvents: "none" }}>
      {rects}
      {linhas.map(l => <line key={"l" + l.x} x1={l.x + 0.5} x2={l.x + 0.5} y1={0} y2={altura} stroke={baixo === "dia" || px < 6 ? "#eef2f6" : "#f1f5f9"} />)}
    </svg>
  );
}

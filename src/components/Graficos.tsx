"use client";
// Gráficos del tablero (SVG propio, sin dependencias). Marcas finas, grilla tenue, un solo eje,
// leyenda + valor final escrito (la identidad nunca depende solo del color) y tooltip al pasar el mouse.
// Colores de la marca (FB-066), validados (daltonismo y contraste): verde #42650f (tono del logo, con croma suficiente
// para no verse gris) y el naranja exacto del logo #ff6600 (con relieve obligatorio: valores escritos y tabla).
import { useState } from "react";

export const COLOR_INGRESOS = "#42650f";
export const COLOR_COSTOS = "#ff6600";
const GRILLA = "#e5e7eb", TEXTO = "#374151", TEXTO_SUAVE = "#6b7280", SUPERFICIE = "#ffffff";

/** $ 1,2 M · $ 850 mil · $ 900 */
export function pesosCorto(v: number) {
  const a = Math.abs(v), s = v < 0 ? "−" : "";
  if (a >= 1e9) return `${s}$ ${(a / 1e9).toLocaleString("es-AR", { maximumFractionDigits: 1 })} mil M`;
  if (a >= 1e6) return `${s}$ ${(a / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 1 })} M`;
  if (a >= 1e3) return `${s}$ ${(a / 1e3).toLocaleString("es-AR", { maximumFractionDigits: 0 })} mil`;
  return `${s}$ ${a.toLocaleString("es-AR", { maximumFractionDigits: 0 })}`;
}
const pesosLargo = (v: number) => v.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
/** FB-262: unidad de los valores (por defecto, pesos). */
export type UnidadGrafico = "pesos" | "usd" | "t" | "t/ha";
function corto(v: number, u: UnidadGrafico = "pesos") {
  if (u === "pesos") return pesosCorto(v);
  if (u === "usd") return pesosCorto(v).replace("$", "US$");
  return `${v.toLocaleString("es-AR", { maximumFractionDigits: u === "t/ha" ? 2 : 0 })} ${u}`;
}
function largo(v: number, u: UnidadGrafico = "pesos") {
  if (u === "pesos") return pesosLargo(v);
  if (u === "usd") return `US$ ${v.toLocaleString("es-AR", { maximumFractionDigits: 0 })}`;
  return corto(v, u);
}

/** Marcas "lindas" del eje (0, 1, 2, 5 × 10ⁿ) que cubren [min, max]. */
function ticks(min: number, max: number, n = 4) {
  if (min === max) max = min + 1;
  const paso0 = (max - min) / n, pot = 10 ** Math.floor(Math.log10(paso0)), f = paso0 / pot;
  const paso = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pot;
  const ini = Math.floor(min / paso) * paso, fin = Math.ceil(max / paso) * paso;
  const r: number[] = [];
  for (let t = ini; t <= fin + paso / 2; t += paso) r.push(Math.round(t * 100) / 100);
  return r;
}

const W = 640, H = 240, M = { izq: 68, der: 70, arr: 12, aba: 26 };

interface Serie { nombre: string; color: string; valores: number[] }

function Leyenda({ series }: { series: { nombre: string; color: string }[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-4 text-xs text-gray-600">
      {series.map((s) => <span key={s.nombre} className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color, height: 3 }} />{s.nombre}</span>)}
    </div>
  );
}

/** Varias series en el tiempo (líneas), con cruz y tooltip por mes. */
export function GraficoLineas({ titulo, meses, series, unidad }: { titulo: string; meses: string[]; series: Serie[]; unidad?: UnidadGrafico }) {
  const [hover, setHover] = useState<number | null>(null);
  const todos = series.flatMap((s) => s.valores);
  const tk = ticks(Math.min(0, ...todos), Math.max(0, ...todos));
  const yMin = tk[0], yMax = tk[tk.length - 1];
  const ancho = W - M.izq - M.der, alto = H - M.arr - M.aba;
  const x = (i: number) => M.izq + (meses.length === 1 ? ancho / 2 : (i * ancho) / (meses.length - 1));
  const y = (v: number) => M.arr + alto - ((v - yMin) / (yMax - yMin || 1)) * alto;
  const ult = meses.length - 1;
  return (
    <figure className="tarjeta p-4">
      <figcaption className="mb-1 text-sm font-semibold text-gray-800">{titulo}</figcaption>
      <Leyenda series={series} />
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={titulo} onMouseLeave={() => setHover(null)}>
          {tk.map((t) => <g key={t}><line x1={M.izq} x2={W - M.der} y1={y(t)} y2={y(t)} stroke={GRILLA} strokeWidth={1} /><text x={M.izq - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill={TEXTO_SUAVE} style={{ fontVariantNumeric: "tabular-nums" }}>{corto(t, unidad)}</text></g>)}
          {meses.map((m, i) => (meses.length <= 12 || i % 2 === ult % 2) && <text key={m} x={x(i)} y={H - 6} textAnchor="middle" fontSize={12} fill={TEXTO_SUAVE}>{m}</text>)}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={M.arr} y2={M.arr + alto} stroke="#9ca3af" strokeWidth={1} />}
          {series.map((s) => (
            <g key={s.nombre}>
              <polyline points={s.valores.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={x(ult)} cy={y(s.valores[ult])} r={4} fill={s.color} stroke={SUPERFICIE} strokeWidth={2} />
              {hover !== null && <circle cx={x(hover)} cy={y(s.valores[hover])} r={4} fill={s.color} stroke={SUPERFICIE} strokeWidth={2} />}
            </g>
          ))}
          {/* Valor final escrito (texto en tinta, no en el color de la serie) */}
          {series.map((s, k) => {
            const ys = series.map((z) => y(z.valores[ult]));
            const choca = series.length > 1 && Math.abs(ys[0] - ys[1]) < 14;
            return <text key={s.nombre} x={x(ult) + 8} y={y(s.valores[ult]) + 4 + (choca ? (k === 0 ? -7 : 7) : 0)} fontSize={12} fill={TEXTO}>{corto(s.valores[ult], unidad)}</text>;
          })}
          {meses.map((m, i) => <rect key={m} x={x(i) - ancho / meses.length / 2} y={M.arr} width={ancho / meses.length} height={alto} fill="transparent" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={-1} />)}
        </svg>
        {hover !== null && (
          <div className="pointer-events-none absolute top-2 z-10 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg" style={{ left: `${Math.min(70, (x(hover) / W) * 100)}%` }}>
            <p className="mb-1 font-semibold text-gray-800">{meses[hover]}</p>
            {series.map((s) => <p key={s.nombre} className="flex items-center gap-2 text-gray-700"><span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />{s.nombre}: <b>{largo(s.valores[hover], unidad)}</b></p>)}
          </div>
        )}
      </div>
    </figure>
  );
}

/** Una serie con signo (resultado por mes): columnas desde la línea de cero; positivas en verde, negativas en naranja. */
export function GraficoResultado({ titulo, meses, valores, unidad }: { titulo: string; meses: string[]; valores: number[]; unidad?: UnidadGrafico }) {
  const [hover, setHover] = useState<number | null>(null);
  const tk = ticks(Math.min(0, ...valores), Math.max(0, ...valores));
  const yMin = tk[0], yMax = tk[tk.length - 1];
  const der = 16, ancho = W - M.izq - der, alto = H - M.arr - M.aba;
  const banda = ancho / meses.length, barra = Math.min(24, banda * 0.6);
  const y = (v: number) => M.arr + alto - ((v - yMin) / (yMax - yMin || 1)) * alto;
  const cero = y(0), r = 4;
  // Columna con el extremo de datos redondeado (4px) y la base recta sobre el cero.
  const columna = (i: number, v: number) => {
    const x0 = M.izq + i * banda + (banda - barra) / 2, x1 = x0 + barra, yv = y(v);
    const h = Math.abs(yv - cero), rr = Math.min(r, h);
    if (h < 0.5) return "";
    return v >= 0
      ? `M${x0},${cero} V${yv + rr} Q${x0},${yv} ${x0 + rr},${yv} H${x1 - rr} Q${x1},${yv} ${x1},${yv + rr} V${cero} Z`
      : `M${x0},${cero} V${yv - rr} Q${x0},${yv} ${x0 + rr},${yv} H${x1 - rr} Q${x1},${yv} ${x1},${yv - rr} V${cero} Z`;
  };
  const ult = valores.length - 1;
  return (
    <figure className="tarjeta p-4">
      <figcaption className="mb-1 text-sm font-semibold text-gray-800">{titulo}</figcaption>
      <Leyenda series={[{ nombre: "Ganancia", color: COLOR_INGRESOS }, { nombre: "Pérdida", color: COLOR_COSTOS }]} />
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={titulo} onMouseLeave={() => setHover(null)}>
          {tk.map((t) => <g key={t}><line x1={M.izq} x2={W - der} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#9ca3af" : GRILLA} strokeWidth={1} /><text x={M.izq - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill={TEXTO_SUAVE} style={{ fontVariantNumeric: "tabular-nums" }}>{corto(t, unidad)}</text></g>)}
          {valores.map((v, i) => <path key={i} d={columna(i, v)} fill={v >= 0 ? COLOR_INGRESOS : COLOR_COSTOS} opacity={hover === null || hover === i ? 1 : 0.55} />)}
          {meses.map((m, i) => <text key={m} x={M.izq + i * banda + banda / 2} y={H - 6} textAnchor="middle" fontSize={12} fill={TEXTO_SUAVE}>{m}</text>)}
          {/* Solo se escribe el valor del último mes; el resto va en el tooltip y en la tabla */}
          <text x={M.izq + ult * banda + banda / 2} y={valores[ult] >= 0 ? y(valores[ult]) - 6 : y(valores[ult]) + 14} textAnchor="middle" fontSize={12} fill={TEXTO}>{corto(valores[ult], unidad)}</text>
          {meses.map((m, i) => <rect key={m} x={M.izq + i * banda} y={M.arr} width={banda} height={alto} fill="transparent" onMouseEnter={() => setHover(i)} />)}
        </svg>
        {hover !== null && (
          <div className="pointer-events-none absolute top-2 z-10 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg" style={{ left: `${Math.min(70, ((M.izq + hover * banda) / W) * 100)}%` }}>
            <p className="font-semibold text-gray-800">{meses[hover]}</p>
            <p className="text-gray-700">Resultado: <b>{largo(valores[hover], unidad)}</b></p>
          </div>
        )}
      </div>
    </figure>
  );
}

/**
 * FB-243: barras horizontales con el nombre y el importe escritos (composición de un total: en qué se va la plata).
 * Un solo color; el porcentaje del total al lado de cada barra.
 */
export function GraficoBarras({ titulo, items, color = COLOR_COSTOS, unidad, porcentaje = true }: { titulo: string; items: { nombre: string; valor: number }[]; color?: string; unidad?: UnidadGrafico; porcentaje?: boolean }) {
  const lista = items.filter((i) => i.valor > 0).sort((a, b) => b.valor - a.valor);
  const max = Math.max(1, ...lista.map((i) => i.valor));
  const total = lista.reduce((a, i) => a + i.valor, 0);
  return (
    <figure>
      <figcaption className="mb-3 text-sm font-semibold text-gray-800">{titulo}</figcaption>
      {!lista.length ? <p className="text-sm text-gray-500">Sin datos.</p> : (
        <ul className="space-y-2">
          {lista.map((i) => (
            <li key={i.nombre} className="grid grid-cols-[minmax(7rem,11rem)_1fr_auto] items-center gap-2 text-xs" title={`${i.nombre}: ${largo(i.valor, unidad)}`}>
              <span className="truncate text-gray-700">{i.nombre}</span>
              <span className="h-3 rounded-r" style={{ width: `${Math.max(1, (i.valor / max) * 100)}%`, background: color }} />
              <span className="whitespace-nowrap tabular-nums text-gray-800">{corto(i.valor, unidad)} {porcentaje && <span className="text-gray-500">· {Math.round((i.valor / total) * 100)} %</span>}</span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}

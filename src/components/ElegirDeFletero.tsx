"use client";
// FB-347: listas desplegables de los choferes y equipos cargados en los fleteros (del fletero elegido o de todos).
import type { DatosFleterosCliente } from "@/lib/viajes/fleteroAuto";

export function ElegirDeFletero({ datos, fletero, que, valor, onElegir, nombreFletero }: { datos: DatosFleterosCliente; fletero?: string; que: "choferes" | "equipos"; valor: string; onElegir: (v: string) => void; nombreFletero: (id: string) => string }) {
  const fuentes = (fletero ? Object.entries(datos).filter(([id]) => id === fletero) : Object.entries(datos)).filter(([, d]) => d[que].length);
  const etiqueta = que === "choferes" ? "Chofer del fletero" : "Equipo del fletero";
  const op = (id: string, i: number) => {
    const d = datos[id];
    if (que === "choferes") { const x = d.choferes[i]; return `${x.nombre}${x.dominio ? ` · ${x.dominio}` : ""}${x.cuil ? ` · CUIL ${x.cuil}` : ""}`; }
    const x = d.equipos[i]; return `${x.dominio}${x.acoplado ? ` + ${x.acoplado}` : ""}`;
  };
  return (
    <label className="block">
      <span className="etiqueta">{etiqueta}</span>
      <select className="input" value={valor} onChange={(e) => e.target.value && onElegir(e.target.value)} disabled={!fuentes.length}>
        <option value="">{!fuentes.length ? (fletero ? `El fletero no tiene ${que} cargados` : `No hay ${que} cargados en los fleteros`) : fletero ? "Elegí…" : `Elegí (completa el fletero)…`}</option>
        {fletero
          ? fuentes.flatMap(([id, d]) => d[que].map((_, i) => <option key={`${id}|${i}`} value={`${id}|${i}`}>{op(id, i)}</option>))
          : fuentes.map(([id, d]) => <optgroup key={id} label={nombreFletero(id)}>{d[que].map((_, i) => <option key={`${id}|${i}`} value={`${id}|${i}`}>{op(id, i)}</option>)}</optgroup>)}
      </select>
      {fuentes.length > 0 && <span className="mt-1 block text-xs text-gray-500">{que === "choferes" ? "Completa el chofer, su CUIL, el equipo que maneja" : "Completa los dominios"}{fletero ? "" : " y el fletero"}. Se cargan en la ficha del fletero.</span>}
    </label>
  );
}

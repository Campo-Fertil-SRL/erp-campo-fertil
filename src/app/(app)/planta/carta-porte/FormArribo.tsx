"use client";
// FB-474: confirmar el arribo con lo que pesó y midió la planta: bruto, tara, humedad, volátil y manipuleo. Muestra las
// mermas (la de humedad sale de la tabla del cereal) y el neto que queda; a ARCA van el bruto y la tara.
import { useState } from "react";
import type { ReglasMerma } from "@/lib/planta/calculos";
import { calcularArribo, mermaHumedadDeTabla } from "@/lib/planta/mermaArribo";
import "./FormArribo.css";

const num = (t: string) => { const v = t.trim().replace(/\./g, "").replace(",", "."); return v && Number.isFinite(Number(v)) ? Number(v) : 0; };
const pct = (t: string) => { const v = t.trim().replace(",", "."); return v && Number.isFinite(Number(v)) ? Number(v) : 0; };
const kg = (n: number) => `${n.toLocaleString("es-AR")} kg`;
const coma = (n: number) => String(n).replace(".", ",");

export function FormArribo({ accion, reglas, cereal, humedad = "" }: { accion: (f: FormData) => void | Promise<void>; reglas: ReglasMerma | null; cereal: string | null; humedad?: string }) {
  // todo se propone de Mermas por cereal y se puede cambiar; la merma por humedad sigue a la tabla hasta que se la escribe
  const [v, setV] = useState({ bruto: "", tara: "", humedad, mermaHumedad: null as string | null, volatil: reglas ? coma(reglas.volatil) : "", manipuleo: reglas ? coma(reglas.manipuleo) : "", zaranda: reglas ? coma(reglas.zaranda) : "" });
  const deTabla = mermaHumedadDeTabla(reglas, pct(v.humedad));
  const mermaHum = v.mermaHumedad ?? (deTabla === null ? "" : coma(deTabla));
  const c = calcularArribo({ bruto: num(v.bruto), tara: num(v.tara), humedad: pct(v.humedad), mermaHumedad: mermaHum.trim() ? pct(mermaHum) : null, volatil: pct(v.volatil), manipuleo: pct(v.manipuleo), zaranda: pct(v.zaranda) }, reglas);
  const campo = (k: Exclude<keyof typeof v, "mermaHumedad">, label: string, modo: "numeric" | "decimal") => (
    <label className="form-arribo__campo"><span className="etiqueta">{label}</span><input name={k === "bruto" ? "pesoBruto" : k === "tara" ? "pesoTara" : k} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} inputMode={modo} className="input" required={k === "bruto" || k === "tara" || k === "humedad"} /></label>
  );
  return (
    <form action={accion} className="form-arribo">
      <div className="form-arribo__campos">
        {campo("bruto", "Peso bruto (kg) *", "numeric")}{campo("tara", "Tara (kg) *", "numeric")}{campo("humedad", "Humedad % *", "decimal")}
        <label className="form-arribo__campo"><span className="etiqueta">Merma por humedad %</span><input name="mermaHumedad" value={mermaHum} onChange={(e) => setV({ ...v, mermaHumedad: e.target.value })} inputMode="decimal" className="input" placeholder={deTabla === null ? "sin tabla" : undefined} /></label>
        {campo("volatil", "Volátil %", "decimal")}{campo("manipuleo", "Manipuleo %", "decimal")}{campo("zaranda", "Zaranda %", "decimal")}
      </div>
      {c.kgSinMerma > 0 && (
        <p className="form-arribo__cuenta">
          Sin merma {kg(c.kgSinMerma)} − humedad {coma(c.pct.humedad)} % ({kg(c.kg.humedad)}) − volátil {kg(c.kg.volatil)} − manipuleo {kg(c.kg.manipuleo)}{c.kg.zaranda ? ` − zaranda ${kg(c.kg.zaranda)}` : ""} = <b>neto {kg(c.neto)}</b>
        </p>
      )}
      <p className="form-arribo__ayuda">
        {!cereal ? "No se reconoció el cereal: escribí los % de merma (o cargalos en Planta → Mermas por cereal). "
          : !reglas?.tabla.length ? `${cereal} no tiene tabla de merma por humedad (Planta → Mermas por cereal): escribí el %. ` : `Los % salen de Mermas por cereal (${cereal.toLowerCase()}); se pueden cambiar. `}
        A ARCA se informan el bruto y la tara; las mermas y el neto van al certificado de depósito.
      </p>
      <div><button className="btn-secundario">Confirmar arribo en ARCA</button></div>
    </form>
  );
}

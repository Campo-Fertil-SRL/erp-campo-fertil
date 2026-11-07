"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { CampoMonto } from "@/components/CampoMonto";
import { guardarGastoCompartidoAccion } from "../acciones";

type Op = { id: number; nombre: string };

/** Alta de un gasto compartido entre equipos (se reparte al consultar) o general de flota (no se reparte). */
export function FormGastoCompartido({ categorias, equipos, criterios }: { categorias: Op[]; equipos: (Op & { categoria: string })[]; criterios: [string, string][] }) {
  const [estado, enviar, pendiente] = useActionState(guardarGastoCompartidoAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const [alcance, setAlcance] = useState("COMPARTIDO");
  const [criterio, setCriterio] = useState("KM");
  const [elegidos, setElegidos] = useState<number[]>([]);
  useEffect(() => { if (estado?.ok) { ref.current?.reset(); setElegidos([]); } }, [estado]);
  const e = estado?.errores ?? {};
  const err = (k: string) => (e[k] ? <span className="text-xs text-red-600">{e[k]}</span> : null);
  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <form ref={ref} action={enviar} className="grid gap-3 sm:grid-cols-4">
      <label className="block"><span className="etiqueta">Fecha</span><input type="date" name="fecha" defaultValue={hoy} className="input w-full" />{err("fecha")}</label>
      <label className="block"><span className="etiqueta">Categoría</span><select name="categoriaId" className="input w-full" defaultValue=""><option value="">Elegí…</option>{categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>{err("categoriaId")}</label>
      <label className="block sm:col-span-2"><span className="etiqueta">Descripción</span><input name="descripcion" className="input w-full" maxLength={300} placeholder="Ej. Seguro de flota agosto" />{err("descripcion")}</label>
      <label className="block"><span className="etiqueta">Importe ($)</span><CampoMonto name="importe" className="input w-full" />{err("importe")}</label>
      <label className="block"><span className="etiqueta">N° de factura (opcional)</span><input name="numeroFactura" className="input w-full" /></label>
      <fieldset className="sm:col-span-2">
        <span className="etiqueta">Alcance</span>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-1"><input type="radio" name="alcance" value="COMPARTIDO" checked={alcance === "COMPARTIDO"} onChange={() => setAlcance("COMPARTIDO")} /> Compartido entre equipos (se reparte)</label>
          <label className="flex items-center gap-1"><input type="radio" name="alcance" value="GENERAL" checked={alcance === "GENERAL"} onChange={() => setAlcance("GENERAL")} /> General de flota (no se reparte)</label>
        </div>
      </fieldset>
      {alcance === "COMPARTIDO" && (
        <>
          <label className="block sm:col-span-2"><span className="etiqueta">Cómo se reparte</span>
            <select name="criterio" value={criterio} onChange={(x) => setCriterio(x.target.value)} className="input w-full">{criterios.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>{err("criterio")}
          </label>
          <fieldset className="sm:col-span-4">
            <span className="etiqueta">Equipos que lo comparten {criterio === "MANUAL" && "(con su %; tienen que sumar 100)"}</span>
            <div className="grid gap-1 text-sm sm:grid-cols-3 lg:grid-cols-4">
              {equipos.map((q) => (
                <label key={q.id} className="flex items-center gap-2">
                  <input type="checkbox" name="equipos" value={q.id} checked={elegidos.includes(q.id)} onChange={(x) => setElegidos((l) => (x.target.checked ? [...l, q.id] : l.filter((y) => y !== q.id)))} />
                  <span className="flex-1">{q.nombre} <span className="text-xs text-gray-500">{q.categoria === "ACOPLADO" ? "acoplado" : "tractor"}</span></span>
                  {criterio === "MANUAL" && elegidos.includes(q.id) && <input name={`pct_${q.id}`} className="input w-20 !py-0.5" placeholder="%" inputMode="decimal" />}
                </label>
              ))}
            </div>
            {err("equipos")}
          </fieldset>
        </>
      )}
      <div className="flex items-center gap-3 sm:col-span-4">
        <button className="btn-primario" disabled={pendiente}>Guardar gasto</button>
        {estado?.mensaje && <span className={`text-sm ${estado.ok ? "text-marca-700" : "text-red-600"}`}>{estado.mensaje}</span>}
      </div>
    </form>
  );
}

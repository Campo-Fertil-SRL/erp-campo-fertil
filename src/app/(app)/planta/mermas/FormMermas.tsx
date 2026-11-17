"use client";
import { useActionState } from "react";
import type { EstadoMermas } from "./acciones";

/** FB-208: mermas de un cereal: humedad base, tabla de humedad (se puede pegar de Excel) y % fijos. */
export function FormMermas({ accion, valores, puede }: { accion: (p: EstadoMermas, f: FormData) => Promise<EstadoMermas>; valores: Record<string, string>; puede: boolean }) {
  const [estado, enviar, pend] = useActionState(accion, undefined);
  const err = estado?.errores ?? {};
  const Num = ({ k, label }: { k: string; label: string }) => (
    <label className="block"><span className="etiqueta">{label}</span>
      <input name={k} defaultValue={valores[k]} inputMode="decimal" disabled={!puede} className={`input ${err[k] ? "!border-red-400" : ""}`} />
      {err[k] && <span className="mt-1 block text-xs text-red-700">{err[k]}</span>}
    </label>
  );
  return (
    <form action={enviar} className="grid gap-4 md:grid-cols-[1fr_1.2fr]">
      <div className="grid content-start gap-3 sm:grid-cols-2">
        <Num k="humedadBase" label="Humedad base %" />
        <Num k="volatil" label="Volátil %" />
        <Num k="manipuleo" label="Manipuleo %" />
        <Num k="zaranda" label="Zaranda %" />
        <p className="text-xs text-gray-600 sm:col-span-2">Volátil, manipuleo y zaranda se descuentan siempre, como % de los kg sin merma. Vacío o 0 = no se descuenta.</p>
      </div>
      <label className="block"><span className="etiqueta">Tabla de merma por humedad (humedad % → merma %)</span>
        <textarea name="tabla" defaultValue={valores.tabla} rows={10} disabled={!puede} placeholder={"14,0\t0,69\n14,5\t1,27\n15,0\t1,84"} className={`input font-mono text-sm ${err.tabla ? "!border-red-400" : ""}`} />
        <span className="mt-1 block text-xs text-gray-600">Una fila por línea: humedad y % de merma. Se puede pegar copiando las dos columnas de Excel. Se busca la humedad base + lo que se secó (humedad de ingreso − humedad a la que se dejó) y se toma la fila más alta que no la supere; hasta la humedad base no hay merma.</span>
        {err.tabla && <span className="mt-1 block text-xs text-red-700">{err.tabla}</span>}
      </label>
      {puede && (
        <div className="flex items-center gap-3 md:col-span-2">
          <button className="btn-primario" disabled={pend}>{pend ? "Guardando…" : "Guardar"}</button>
          {estado?.mensaje && <span className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</span>}
        </div>
      )}
    </form>
  );
}

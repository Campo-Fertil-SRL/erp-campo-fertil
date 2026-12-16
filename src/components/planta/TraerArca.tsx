"use client";
// FB-285: botón «Traer de ARCA» junto al CTG: completa lo vacío del formulario con la carta de porte de ARCA y muestra
// un resumen (estado, kilos de origen y de descarga) y las diferencias con lo que ya estaba cargado (no lo pisa).
import { useState } from "react";
import { traerArcaAccion } from "@/app/(app)/planta/acciones-arca";

const ETIQUETAS: Record<string, string> = {
  fecha: "Fecha", fechaCartaPorte: "Fecha de la carta de porte", productoId: "Cereal", productorId: "Productor", titularId: "Titular", compradorId: "Comprador",
  kgDeclarado: "Kg declarados", kgDeclarados: "Kg declarados", kgDescargados: "Kg descargados", transporte: "Transporte", chofer: "Chofer", patente: "Patente",
  destino: "Destino", localidad: "Localidad", remitenteComercial: "Remitente comercial", km: "Km", cartaPorte: "Carta de porte",
};
const igual = (a: string, b: string) => a.replace(/\W/g, "").toUpperCase() === b.replace(/\W/g, "").toUpperCase();

export function TraerArca({ ctg, uso, valores, aplicar, nombre }: {
  ctg: string; uso: "ingreso" | "egreso"; valores: Record<string, string>;
  /** Recibe solo los campos a completar (los vacíos) */ aplicar: (x: Record<string, string>) => void;
  /** Para mostrar un id (cliente, cereal) con su nombre en las diferencias */ nombre?: (k: string, x: string) => string;
}) {
  const [pend, setPend] = useState(false);
  const [r, setR] = useState<Awaited<ReturnType<typeof traerArcaAccion>> | null>(null);
  const [cambios, setCambios] = useState<{ completados: string[]; distintos: [string, string, string][] }>({ completados: [], distintos: [] });
  const traer = async () => {
    setPend(true);
    const x = await traerArcaAccion(ctg, uso).catch((e) => ({ ok: false as const, error: (e as Error).message }));
    setPend(false); setR(x);
    if (!x.ok) return;
    const nuevos: Record<string, string> = {}, distintos: [string, string, string][] = [];
    for (const [k, val] of Object.entries(x.valores)) {
      if (k === "ctg") continue;
      const actual = valores[k] ?? "";
      if (!actual.trim()) nuevos[k] = val;
      else if (!igual(actual, val)) distintos.push([ETIQUETAS[k] ?? k, nombre ? nombre(k, val) : val, nombre ? nombre(k, actual) : actual]);
    }
    aplicar(nuevos);
    setCambios({ completados: Object.keys(nuevos).map((k) => ETIQUETAS[k] ?? k), distintos });
  };
  return (
    <div className="sm:col-span-2 lg:col-span-4">
      <button type="button" className="btn-secundario" onClick={traer} disabled={pend || ctg.replace(/\D/g, "").length < 8}>{pend ? "Consultando ARCA…" : "Traer de ARCA"}</button>
      {ctg.replace(/\D/g, "").length < 8 && <span className="ml-2 text-xs text-gray-500">Escribí el CTG para traer la carta de porte de ARCA</span>}
      {r && !r.ok && <p className="mt-2 text-sm text-red-700">{r.error}</p>}
      {r?.ok && (
        <div className="mt-2 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm">
          <p className="mb-2 font-medium text-marca-900">Carta de porte en ARCA · CTG {r.cpe.ctg}</p>
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {r.resumen.map(([k, x]) => <div key={k} className="flex gap-2"><dt className="text-gray-600">{k}:</dt><dd className="font-medium">{x}</dd></div>)}
          </dl>
          {r.avisos.map((a) => <p key={a} className="mt-1 text-amber-800">⚠ {a}</p>)}
          {/* FB-429: todo lo que devolvió ARCA de esta CTG, campo por campo */}
          {r.cpe.todo?.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-marca-700">Todo lo que trae ARCA de esta CTG ({r.cpe.todo.length} datos)</summary>
              <dl className="mt-1 grid gap-x-6 gap-y-0.5 text-xs sm:grid-cols-2">
                {r.cpe.todo.map(([k, x], i) => <div key={`${k}-${i}`} className="flex gap-2"><dt className="text-gray-600">{k}:</dt><dd className="font-medium break-all">{x}</dd></div>)}
              </dl>
            </details>
          )}
          <p className="mt-2 text-green-800">{cambios.completados.length ? `Se completó: ${cambios.completados.join(", ")}.` : "No había campos vacíos para completar."}</p>
          {cambios.distintos.length > 0 && (
            <div className="mt-1 text-amber-800">Distinto de lo cargado (no se cambió):
              <ul className="list-disc pl-5">{cambios.distintos.map(([k, a, c]) => <li key={k}>{k}: ARCA dice <b>{a}</b>, cargado <b>{c}</b></li>)}</ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

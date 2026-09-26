"use client";
import { useActionState } from "react";
import { crearCampaniasPorProductoAccion } from "./acciones";

export function CrearPorProducto({ cultivos, ciclo }: { cultivos: { valor: string; etiqueta: string }[]; ciclo: string }) {
  const [estado, enviar, pendiente] = useActionState(crearCampaniasPorProductoAccion, undefined);
  return (
    <details className="tarjeta mb-5 p-4" open={!!estado}>
      <summary className="cursor-pointer font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">+ Crear campañas por producto</summary>
      <form action={enviar} className="mt-3 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block w-32"><span className="etiqueta">Ciclo *</span><input name="ciclo" defaultValue={ciclo} className="input" placeholder="2026/2027" /></label>
          <label className="block w-40"><span className="etiqueta">Inicio</span><input type="date" name="fechaInicio" className="input" /></label>
          <label className="block w-40"><span className="etiqueta">Fin</span><input type="date" name="fechaFin" className="input" /></label>
          <label className="block w-40"><span className="etiqueta">Estado</span>
            <select name="estado" className="input" defaultValue="PLANIFICADA"><option value="PLANIFICADA">Planificada</option><option value="EN_CURSO">En curso</option><option value="CERRADA">Cerrada</option></select>
          </label>
        </div>
        <fieldset>
          <legend className="etiqueta">Productos</legend>
          <div className="flex flex-wrap gap-3">
            {cultivos.map((c) => (
              <label key={c.valor} className="flex items-center gap-1.5 rounded-md border border-gray-200 px-2.5 py-1.5 text-sm">
                <input type="checkbox" name="cultivoId" value={c.valor} className="h-4 w-4 accent-marca-600" /> {c.etiqueta}
              </label>
            ))}
          </div>
        </fieldset>
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Creando…" : "Crear campañas"}</button>
        {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-orange-700"}`}>{estado.mensaje}</p>}
      </form>
    </details>
  );
}

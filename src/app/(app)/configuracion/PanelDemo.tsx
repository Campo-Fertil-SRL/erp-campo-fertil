"use client";
import { useActionState } from "react";
import { accionDemo } from "./acciones";

export function PanelDemo({ hayDemo }: { hayDemo: boolean }) {
  const [estado, enviar, pendiente] = useActionState(accionDemo, undefined);
  return (
    <div className="tarjeta mt-5 p-4">
      <h2 className="text-sm font-semibold">Datos de demostración</h2>
      <p className="mb-3 text-sm text-gray-600">Datos ficticios para probar el sistema (campos, flota, choferes, 30 viajes con retornos…). Están marcados como demo y se pueden eliminar antes de trabajar con datos reales.</p>
      <form action={enviar} className="flex flex-wrap gap-2" onSubmit={(e) => { if ((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "borrar" && !confirm("¿Eliminar todos los datos demo?")) e.preventDefault(); }}>
        <button name="op" value="cargar" className="btn-primario" disabled={pendiente || hayDemo}>{pendiente ? "Procesando…" : "Cargar datos demo"}</button>
        <button name="op" value="borrar" className="btn-peligro" disabled={pendiente || !hayDemo}>Eliminar datos demo</button>
      </form>
      {estado?.mensaje && <p className={`mt-3 text-sm ${estado.error ? "text-red-700" : "text-green-700"}`}>{estado.mensaje}</p>}
    </div>
  );
}

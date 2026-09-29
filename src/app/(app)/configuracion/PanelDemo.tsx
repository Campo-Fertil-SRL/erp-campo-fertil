"use client";
import { useActionState } from "react";
import { accionDemo } from "./acciones";

export function PanelDemo({ hayDemo }: { hayDemo: boolean }) {
  const [estado, enviar, pendiente] = useActionState(accionDemo, undefined);
  return (
    <div className="tarjeta mt-5 p-4">
      <h2 className="text-sm font-semibold">Datos de demostración</h2>
      <p className="mb-3 text-sm text-gray-600">Datos ficticios para probar el sistema (campos, flota, choferes, 30 viajes con retornos…). Están marcados como demo ([DEMO]) y se pueden regenerar o eliminar sin tocar los datos reales. Incluye un usuario por rol (administrador, administración, logística, campo y consulta @demo.erp) para probar permisos.</p>
      <form action={enviar} className="flex flex-wrap gap-2" onSubmit={(e) => { const op = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value"); if ((op === "borrar" && !confirm("¿Eliminar todos los datos demo?")) || (op === "regenerar" && !confirm("¿Borrar los datos demo y volver a cargarlos? Los datos reales no se tocan."))) e.preventDefault(); }}>
        <button name="op" value="cargar" className="btn-primario" disabled={pendiente || hayDemo}>{pendiente ? "Procesando…" : "Cargar datos demo"}</button>
        <button name="op" value="regenerar" className="btn-secundario" disabled={pendiente || !hayDemo}>Regenerar datos demo</button>
        <button name="op" value="borrar" className="btn-peligro" disabled={pendiente || !hayDemo}>Eliminar datos demo</button>
      </form>
      {estado?.mensaje && <p className={`mt-3 text-sm ${estado.error ? "text-red-700" : "text-green-700"}`}>{estado.mensaje}</p>}
    </div>
  );
}

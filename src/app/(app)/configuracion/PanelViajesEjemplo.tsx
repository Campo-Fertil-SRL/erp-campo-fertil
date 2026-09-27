"use client";
import { useActionState } from "react";
import { accionViajesEjemplo } from "./acciones";

/** Viajes de ejemplo con los choferes, equipos y clientes cargados, para ver las comisiones. Se borran con un clic. */
export function PanelViajesEjemplo({ hay }: { hay: boolean }) {
  const [estado, enviar, pendiente] = useActionState(accionViajesEjemplo, undefined);
  return (
    <div className="tarjeta mt-5 p-4">
      <h2 className="text-sm font-semibold">Viajes de ejemplo para ver las comisiones de los choferes</h2>
      <p className="mb-3 text-sm text-gray-600">
        Genera 4 viajes finalizados por chofer (de los últimos 40 días, con un CTG de ejemplo) con <b>tus</b> choferes, equipos o tractores, clientes y destinos, calculando la comisión con la regla o modalidad de cada chofer.
        No cambia el estado de los camiones. Quedan marcados como <b>[EJEMPLO]</b> y se eliminan con el botón de abajo (si los liquidaste, primero anulá esa liquidación).
      </p>
      <form action={enviar} className="flex flex-wrap gap-2" onSubmit={(e) => { if ((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "borrar" && !confirm("¿Eliminar los viajes de ejemplo?")) e.preventDefault(); }}>
        <button name="op" value="cargar" className="btn-primario" disabled={pendiente || hay}>{pendiente ? "Procesando…" : "Cargar viajes de ejemplo"}</button>
        <button name="op" value="borrar" className="btn-peligro" disabled={pendiente || !hay}>Eliminar viajes de ejemplo</button>
      </form>
      {estado?.mensaje && <p className={`mt-3 text-sm ${estado.error ? "text-red-700" : "text-green-700"}`}>{estado.mensaje}</p>}
    </div>
  );
}

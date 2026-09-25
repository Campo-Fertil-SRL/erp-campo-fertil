"use client";
import { useActionState, useEffect, useState } from "react";
import type { EstadoAccion } from "./acciones";

interface Props {
  accion: (p: EstadoAccion, f: FormData) => Promise<EstadoAccion>;
  siguientes: { codigo: string; nombre: string }[];
  puedeCancelar: boolean;
  toneladas: string;
  kmReales: string;
  grande?: boolean;
}

/** Botones para avanzar el viaje. Finalizar pide toneladas y km reales. */
export function AccionesEstado({ accion, siguientes, puedeCancelar, toneladas, kmReales, grande }: Props) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const [destino, setDestino] = useState<string | null>(null);
  useEffect(() => { if (estado?.valores?.ok) setDestino(null); }, [estado]);
  const boton = grande ? "btn-primario w-full !py-3 text-base" : "btn-primario";
  if (!siguientes.length && !puedeCancelar) return null;
  return (
    <div className="space-y-3">
      {estado?.mensaje && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</p>}
      {!destino ? (
        <div className={grande ? "grid gap-2" : "flex flex-wrap gap-2"}>
          {siguientes.slice(0, grande ? 1 : 3).map((s) => (
            <button key={s.codigo} type="button" className={boton} onClick={() => setDestino(s.codigo)}>→ {s.nombre}</button>
          ))}
          {puedeCancelar && <button type="button" className="btn-peligro" onClick={() => setDestino("CANCELADO")}>Cancelar viaje</button>}
        </div>
      ) : (
        <form action={enviar} className="tarjeta space-y-3 p-3">
          <input type="hidden" name="estado" value={destino} />
          <p className="text-sm font-medium">{destino === "CANCELADO" ? "¿Cancelar el viaje? Quedará registrado y no se puede deshacer." : `Pasar a “${siguientes.find((s) => s.codigo === destino)?.nombre}”`}</p>
          {(destino === "FINALIZADO" || destino === "DESCARGANDO") && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="etiqueta">Toneladas {destino === "FINALIZADO" && <span className="text-red-500">*</span>}</label>
                <input name="toneladas" inputMode="decimal" defaultValue={toneladas} className="input" />
                {estado?.errores?.toneladas && <p className="text-xs text-red-600">{estado.errores.toneladas}</p>}
              </div>
              {destino === "FINALIZADO" && (
                <div>
                  <label className="etiqueta">Km reales <span className="text-red-500">*</span></label>
                  <input name="kmReales" inputMode="numeric" defaultValue={kmReales} className="input" />
                  {estado?.errores?.kmReales && <p className="text-xs text-red-600">{estado.errores.kmReales}</p>}
                </div>
              )}
            </div>
          )}
          <div>
            <label className="etiqueta">Observación (opcional)</label>
            <input name="observacion" className="input" maxLength={500} placeholder={destino === "CANCELADO" ? "Motivo de la cancelación" : "Ej. demora en balanza"} />
          </div>
          <div className="flex gap-2">
            <button className={destino === "CANCELADO" ? "btn-peligro" : "btn-primario"} disabled={pendiente}>{pendiente ? "Guardando…" : "Confirmar"}</button>
            <button type="button" className="btn-secundario" onClick={() => setDestino(null)}>Volver</button>
          </div>
        </form>
      )}
    </div>
  );
}

"use client";
// FB-302: arrastrar eventos cargados a mano de un día a otro (en compu; en el celular se cambia desde «Editar»).
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { moverEventoAccion } from "./acciones";

const TIPO = "application/x-erp-evento";

/** Un evento que se puede agarrar (solo los cargados a mano y que no se repiten). */
export function EventoArrastrable({ id, children, className, title }: { id: number; children: ReactNode; className: string; title: string }) {
  return (
    <div draggable onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData(TIPO, String(id)); e.dataTransfer.effectAllowed = "move"; }}
      className={`${className} cursor-grab active:cursor-grabbing`} title={`${title} · arrastralo a otro día para moverlo`}>{children}</div>
  );
}

/** Un día de la grilla donde se puede soltar un evento. */
export function DiaDestino({ fecha, children }: { fecha: string; children: ReactNode }) {
  const router = useRouter();
  const [encima, setEncima] = useState(false);
  const [pend, iniciar] = useTransition();
  return (
    <div className={`relative ${encima ? "bg-marca-100 ring-2 ring-inset ring-marca-600" : ""} ${pend ? "opacity-60" : ""}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes(TIPO)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setEncima(true); } }}
      onDragLeave={() => setEncima(false)}
      onDrop={(e) => {
        setEncima(false);
        const id = Number(e.dataTransfer.getData(TIPO));
        if (!id) return;
        e.preventDefault();
        iniciar(async () => {
          const r = await moverEventoAccion(id, fecha);
          if (!r.ok) window.alert(r.error);
          router.refresh();
        });
      }}>
      {children}
    </div>
  );
}

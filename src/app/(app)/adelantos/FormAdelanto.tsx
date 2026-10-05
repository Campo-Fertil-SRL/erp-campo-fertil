"use client";
import { useActionState, useEffect, useRef } from "react";
import { crearAdelantoAccion } from "../liquidaciones/acciones";
import { CampoMonto } from "@/components/CampoMonto";

export function FormAdelanto({ choferes }: { choferes: { valor: string; etiqueta: string }[] }) {
  const [e, enviar, pend] = useActionState(crearAdelantoAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (e?.ok) ref.current?.reset(); }, [e]);
  return (
    <form ref={ref} action={enviar} className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
      <select name="choferId" className="input lg:col-span-2"><option value="">Chofer…</option>{choferes.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select>
      <input type="date" name="fecha" defaultValue={new Date().toISOString().slice(0, 10)} className="input" />
      <CampoMonto name="importe" placeholder="Importe $" className="input" />
      <select name="medio" className="input"><option>Efectivo</option><option>Transferencia</option><option>Otro</option></select>
      <input name="concepto" placeholder="Concepto" className="input lg:col-span-5" />
      <button className="btn-primario" disabled={pend}>Registrar</button>
      {e?.mensaje && <p className={`text-sm sm:col-span-full ${e.ok ? "text-green-700" : "text-red-700"}`}>{e.mensaje}</p>}
    </form>
  );
}

"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { EstadoRapido } from "@/components/FormRapido";

type Op = { valor: string; etiqueta: string };
export interface ValoresContrato { razonSocialId: string; arrendador: string; uso: string; hectareas: string; forma: string; moneda: string; grano: string; valorHa: string; referencia: string; inicio: string; vencimiento: string; observaciones: string }

/** FB-178: alta / edición de un contrato de arrendamiento del campo. La moneda y el grano aparecen según la forma. */
export function FormContrato({ accion, inicial, razones, editando, cancelarHref, propio = false }: { accion: (p: EstadoRapido, f: FormData) => Promise<EstadoRapido>; inicial: ValoresContrato; razones: Op[]; editando: boolean; cancelarHref: string; propio?: boolean }) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const [forma, setForma] = useState(inicial.forma);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (estado?.ok && !editando) { ref.current?.reset(); setForma(""); } }, [estado, editando]);
  const err = estado?.errores ?? {};
  const campo = (n: keyof ValoresContrato, etiqueta: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block"><span className="etiqueta">{etiqueta}</span>
      <input name={n} defaultValue={inicial[n]} className={`input ${err[n] ? "!border-red-400" : ""}`} {...extra} />
      {err[n] && <span className="text-xs text-red-700">{err[n]}</span>}
    </label>
  );
  const sel = (n: keyof ValoresContrato, etiqueta: string, ops: Op[], vacio: string, onChange?: (v: string) => void) => (
    <label className="block"><span className="etiqueta">{etiqueta}</span>
      <select name={n} defaultValue={inicial[n]} onChange={onChange ? (e) => onChange(e.target.value) : undefined} className={`input ${err[n] ? "!border-red-400" : ""}`}>
        <option value="">{vacio}</option>{ops.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
      </select>
      {err[n] && <span className="text-xs text-red-700">{err[n]}</span>}
    </label>
  );
  // FB-220: en un campo propio solo importan el uso y el valor estimado; lo demás se conserva oculto
  const oculto = (n: keyof ValoresContrato, v?: string) => <input type="hidden" name={n} defaultValue={v ?? inicial[n]} />;
  const formaValor = (
    <>
      {sel("forma", "Forma *", [{ valor: "MONTO_HA", etiqueta: "Monto por ha" }, { valor: "GRANO_HA", etiqueta: "Grano por ha (quintales)" }, { valor: "CARNE_HA", etiqueta: "Kilos de carne por ha" }, { valor: "PCT_COSECHA", etiqueta: "% de cosecha" }], "Seleccionar…", setForma)}
      {campo("valorHa", forma === "PCT_COSECHA" ? "% acordado de la cosecha *" : propio ? "Valor estimado por ha (por campaña) *" : "Valor por ha (por campaña) *", { inputMode: "decimal" })}
      {forma === "PCT_COSECHA" && <p className="text-xs text-gray-600 sm:col-span-2">{propio ? "Se estima: rendimiento del campo (t/ha) × ha × % × precio del cereal (el cargado en la cosecha o, si no tiene, la pizarra)." : "Se paga: rendimiento del campo (t/ha) × ha contratadas × % acordado × precio del cereal (el cargado en la cosecha o, si no tiene, la pizarra). Los pagos se cargan en pesos."}</p>}
      {forma === "MONTO_HA" && sel("moneda", "Moneda *", [{ valor: "ARS", etiqueta: "Pesos" }, { valor: "USD", etiqueta: "Dólares (USD)" }], "Seleccionar…")}
      {forma === "GRANO_HA" && sel("grano", "Grano *", [{ valor: "SOJA", etiqueta: "Soja" }, { valor: "MAIZ", etiqueta: "Maíz" }, { valor: "TRIGO", etiqueta: "Trigo" }, { valor: "GIRASOL", etiqueta: "Girasol" }, { valor: "SORGO", etiqueta: "Sorgo" }], "Seleccionar…")}
    </>
  );
  const uso = (
    <label className="block"><span className="etiqueta">Uso</span>
      <select name="uso" defaultValue={inicial.uso || "TODOS"} className="input">
        <option value="TODOS">Campo entero (cualquier uso)</option><option value="AGRICOLA">Agricultura</option><option value="GANADERO">Ganadería</option>
      </select>
    </label>
  );
  const botones = (
    <div className="flex flex-wrap items-center gap-3">
      <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : editando ? "Guardar cambios" : propio ? "Agregar valor estimado" : "Agregar contrato"}</button>
      {editando && <Link href={cancelarHref} className="btn-secundario">Cancelar</Link>}
      {estado?.mensaje && <span className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`} role="status">{estado.mensaje}</span>}
    </div>
  );
  if (propio) return (
    <form ref={ref} action={enviar} className="space-y-3">
      {oculto("razonSocialId", inicial.razonSocialId || razones[0]?.valor || "")}{oculto("arrendador")}{oculto("hectareas")}{oculto("referencia")}{oculto("inicio")}{oculto("vencimiento")}{oculto("observaciones")}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{uso}{formaValor}</div>
      {botones}
    </form>
  );
  return (
    <form ref={ref} action={enviar} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* FB-186: cada razón social una sola vez; sin elegir, la predeterminada (la primera de la lista) */}
        <label className="block"><span className="etiqueta">Imputa a (razón social)</span>
          <select name="razonSocialId" defaultValue={inicial.razonSocialId || razones[0]?.valor || ""} className={`input ${err.razonSocialId ? "!border-red-400" : ""}`}>
            {razones.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
          </select>
          {err.razonSocialId && <span className="text-xs text-red-700">{err.razonSocialId}</span>}
        </label>
        {campo("arrendador", "Arrendador", { placeholder: "Dueño de esa parte", maxLength: 120 })}
        {uso}
        {campo("hectareas", "Hectáreas", { inputMode: "decimal", placeholder: "Vacío: todo el campo" })}
        {formaValor}
        {campo("referencia", "Contrato / referencia", { maxLength: 120 })}
        {campo("inicio", "Inicio", { type: "date" })}
        {campo("vencimiento", "Vencimiento", { type: "date" })}
        {campo("observaciones", "Observaciones", { maxLength: 500 })}
      </div>
      {botones}
    </form>
  );
}

"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { OpcionCombo } from "@/components/Combo";
import type { EstadoFin } from "@/app/(app)/finanzas-acciones";
import { CampoMonto } from "@/components/CampoMonto";

const hoy = () => new Date().toISOString().slice(0, 10);
function useFormulario(accion: (p: EstadoFin, f: FormData) => Promise<EstadoFin>) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (estado?.ok) ref.current?.reset(); }, [estado]);
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => enviar(f)); };
  return { estado, pendiente, ref, onSubmit };
}
const Mensaje = ({ e }: { e: EstadoFin }) => (e?.mensaje ? <p className={`text-sm sm:col-span-full ${e.ok ? "text-green-700" : "text-red-700"}`}>{e.mensaje}</p> : null);

export function FormTransferencia({ accion, cuentas }: { accion: (p: EstadoFin, f: FormData) => Promise<EstadoFin>; cuentas: OpcionCombo[] }) {
  const { estado, pendiente, ref, onSubmit } = useFormulario(accion);
  return (
    <form ref={ref} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
      <label className="block"><span className="etiqueta">Fecha</span><input type="date" name="fecha" defaultValue={hoy()} className="input" /></label>
      <label className="block"><span className="etiqueta">Desde</span><select name="desdeId" className="input">{cuentas.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
      <label className="block"><span className="etiqueta">Hacia</span><select name="haciaId" defaultValue={cuentas[1]?.valor} className="input">{cuentas.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
      <label className="block"><span className="etiqueta">Importe</span><CampoMonto name="importe" className="input" required /></label>
      <label className="block"><span className="etiqueta">Detalle</span><input name="descripcion" placeholder="Ej. depósito de efectivo" className="input" /></label>
      <button className="btn-secundario self-end" disabled={pendiente}>{pendiente ? "Guardando…" : "Transferir"}</button>
      <Mensaje e={estado} />
    </form>
  );
}

export function FormMovimientoDirecto({ accion, cuentas, gastos, ingresos, centros }: { accion: (p: EstadoFin, f: FormData) => Promise<EstadoFin>; cuentas: OpcionCombo[]; gastos: OpcionCombo[]; ingresos: OpcionCombo[]; centros: OpcionCombo[] }) {
  const { estado, pendiente, ref, onSubmit } = useFormulario(accion);
  const [tipo, setTipo] = useState("GASTO");
  const cats = tipo === "GASTO" ? gastos : ingresos;
  return (
    <form ref={ref} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-8">
      <label className="block"><span className="etiqueta">Tipo</span><select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className="input"><option value="GASTO">Gasto (sale)</option><option value="INGRESO">Ingreso (entra)</option></select></label>
      <label className="block"><span className="etiqueta">Fecha</span><input type="date" name="fecha" defaultValue={hoy()} className="input" /></label>
      <label className="block"><span className="etiqueta">Caja / banco</span><select name="cuentaId" className="input">{cuentas.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
      <label className="block"><span className="etiqueta">Categoría</span><select name="categoria" key={tipo} className="input">{cats.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
      <label className="block"><span className="etiqueta">Centro de costo</span><select name="centroCosto" className="input" defaultValue="ADMINISTRACION"><option value="">—</option>{centros.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
      <label className="block"><span className="etiqueta">Importe</span><CampoMonto name="importe" className="input" required /></label>
      <label className="block"><span className="etiqueta">Detalle</span><input name="descripcion" className="input" required /></label>
      <button className={`${tipo === "GASTO" ? "btn-peligro" : "btn-primario"} self-end`} disabled={pendiente}>{pendiente ? "Guardando…" : "Registrar"}</button>
      <Mensaje e={estado} />
    </form>
  );
}

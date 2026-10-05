"use client";
import Link from "next/link";
import { startTransition, useActionState, useEffect, useState } from "react";
import { Combo, type OpcionCombo } from "@/components/Combo";
import { parsearNumero } from "@/lib/validaciones";
import { pesos, fecha as fmtFecha } from "@/lib/formato";
import type { EstadoFin } from "@/app/(app)/finanzas-acciones";
import { CampoMonto } from "@/components/CampoMonto";

export type Pendiente = { id: number; nombre: string; fecha: string; vencimiento: string | null; total: string; pendiente: string; tipo: string };
const MEDIOS: [string, string][] = [["TRANSFERENCIA", "Transferencia"], ["EFECTIVO", "Efectivo"], ["CHEQUE", "Cheque"], ["ECHEQ", "E-cheq"], ["TARJETA", "Tarjeta"], ["RETENCION", "Retención (certificado)"], ["OTRO", "Otro"]];
const n = (s: string) => { const p = parsearNumero(s ?? ""); return p && p !== "NaN" ? Number(p) : 0; };
const aTexto = (x: number) => (Math.round(x * 100) / 100).toFixed(2).replace(".", ",");

type Medio = { clave: number; medio: string; importe: string; cuentaId: string; referencia: string; fecha: string };

/**
 * Cobranza a un cliente o pago a un proveedor: medios (el total es su suma) e imputación a los comprobantes pendientes.
 * Lo que no se imputa queda a cuenta y se puede imputar después.
 */
export function FormCobroPago({ modo, accion, entidades, cuentas, cargar, entidadInicial }: {
  modo: "cobranza" | "pago";
  accion: (p: EstadoFin, f: FormData) => Promise<EstadoFin>;
  entidades: OpcionCombo[];
  cuentas: OpcionCombo[];
  cargar: (id: number) => Promise<{ pendientes: Pendiente[] }>;
  entidadInicial?: string;
}) {
  const [estado, enviar, enviando] = useActionState(accion, undefined);
  const [entidad, setEntidad] = useState(entidadInicial ?? "");
  const [pendientes, setPendientes] = useState<Pendiente[]>([]);
  const [imputado, setImputado] = useState<Record<number, string>>({});
  const [medios, setMedios] = useState<Medio[]>([{ clave: 0, medio: "TRANSFERENCIA", importe: "", cuentaId: cuentas[0]?.valor ?? "", referencia: "", fecha: "" }]);
  const [cargando, setCargando] = useState(false);
  const err = estado?.errores ?? {};
  const campoEntidad = modo === "cobranza" ? "clienteId" : "proveedorId";

  useEffect(() => {
    if (!entidad) { setPendientes([]); return; }
    let vigente = true;
    setCargando(true);
    cargar(Number(entidad)).then((r) => { if (vigente) { setPendientes(r.pendientes); setImputado({}); setCargando(false); } });
    return () => { vigente = false; };
  }, [entidad, cargar]);

  const total = medios.reduce((t, m) => t + n(m.importe), 0);
  const totalImputado = Object.values(imputado).reduce((t, v) => t + n(v), 0);
  const aCuenta = Math.round((total - totalImputado) * 100) / 100 || 0;
  const cambiarMedio = (clave: number, c: Partial<Medio>) => setMedios((ms) => ms.map((m) => (m.clave === clave ? { ...m, ...c } : m)));
  // Reparte el total entre los comprobantes, del vencimiento más viejo al más nuevo.
  const autoImputar = () => {
    let resto = total;
    const nuevo: Record<number, string> = {};
    for (const p of pendientes) {
      if (resto <= 0) break;
      const x = Math.min(resto, Number(p.pendiente));
      nuevo[p.id] = aTexto(x);
      resto = Math.round((resto - x) * 100) / 100;
    }
    setImputado(nuevo);
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); const datos = new FormData(e.currentTarget); startTransition(() => enviar(datos)); }} className="space-y-5">
      {estado?.mensaje && !estado.ok && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</p>}
      <section className="tarjeta grid gap-4 p-4 sm:grid-cols-3">
        <div className="sm:col-span-2"><Combo id={campoEntidad} name={campoEntidad} label={modo === "cobranza" ? "Cliente" : "Proveedor"} requerido opciones={entidades} valor={entidad} onChange={setEntidad} error={err[campoEntidad]} /></div>
        <div><label className="etiqueta" htmlFor="fecha">Fecha *</label><input id="fecha" type="date" name="fecha" defaultValue={new Date().toISOString().slice(0, 10)} className="input" />{err.fecha && <p className="text-xs text-red-600">{err.fecha}</p>}</div>
        <div className="sm:col-span-3"><label className="etiqueta" htmlFor="observaciones">Observaciones</label><input id="observaciones" name="observaciones" className="input" /></div>
      </section>

      <section className="tarjeta p-4">
        <h2 className="mb-3 font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">{modo === "cobranza" ? "Cómo pagó" : "Cómo se paga"}</h2>
        <div className="space-y-2">
          {medios.map((m) => (
            <div key={m.clave} className="grid items-end gap-2 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1.5fr_1.2fr_1fr_auto]">
              <label className="block"><span className="etiqueta">Medio</span>
                <select name="medMedio" value={m.medio} onChange={(e) => cambiarMedio(m.clave, { medio: e.target.value })} className="input">{MEDIOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
              <label className="block"><span className="etiqueta">Importe</span><CampoMonto name="medImporte" value={m.importe} onValor={(valor) => cambiarMedio(m.clave, { importe: valor })} className="input" /></label>
              <label className="block"><span className="etiqueta">{m.medio === "RETENCION" ? "Cuenta (no aplica)" : "Caja / banco"}</span>
                <select name="medCuenta" value={m.medio === "RETENCION" ? "" : m.cuentaId} disabled={m.medio === "RETENCION"} onChange={(e) => cambiarMedio(m.clave, { cuentaId: e.target.value })} className="input">
                  <option value="">—</option>{cuentas.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}
                </select>
                {m.medio === "RETENCION" && <input type="hidden" name="medCuenta" value="" />}
              </label>
              <label className="block"><span className="etiqueta">{m.medio === "RETENCION" ? "N.º certificado" : m.medio.includes("CHEQ") ? "N.º de cheque" : "Referencia"}</span><input name="medReferencia" value={m.referencia} onChange={(e) => cambiarMedio(m.clave, { referencia: e.target.value })} className="input" /></label>
              <label className="block"><span className="etiqueta">Fecha de cobro (cheques)</span><input type="date" name="medFecha" value={m.fecha} onChange={(e) => cambiarMedio(m.clave, { fecha: e.target.value })} className="input" /></label>
              <div className="pb-2">{medios.length > 1 && <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => setMedios((ms) => ms.filter((x) => x.clave !== m.clave))}>Quitar</button>}</div>
            </div>
          ))}
        </div>
        <button type="button" className="mt-2 text-sm text-marca-700 hover:underline" onClick={() => setMedios((ms) => [...ms, { clave: Math.max(...ms.map((x) => x.clave)) + 1, medio: "EFECTIVO", importe: "", cuentaId: cuentas[0]?.valor ?? "", referencia: "", fecha: "" }])}>+ Otro medio</button>
        {err.medios && <p className="mt-1 text-xs text-red-600">{err.medios}</p>}
        {cuentas.length === 0 && <p className="mt-1 text-xs text-amber-700">No hay cajas ni bancos cargados. <Link className="underline" href="/cuentas-tesoreria/nuevo">Crear una cuenta</Link>.</p>}
        <p className="mt-3 text-right text-lg font-semibold">Total: {pesos(total)}</p>
      </section>

      <section className="tarjeta overflow-x-auto p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Imputar a comprobantes</h2>
          {pendientes.length > 0 && <button type="button" className="btn-secundario" onClick={autoImputar} disabled={total <= 0}>Imputar automáticamente</button>}
        </div>
        {!entidad ? <p className="text-sm text-gray-500">Elegí {modo === "cobranza" ? "el cliente" : "el proveedor"} para ver sus comprobantes pendientes.</p>
          : cargando ? <p className="text-sm text-gray-500">Cargando…</p>
          : pendientes.length === 0 ? <p className="text-sm text-gray-500">No tiene comprobantes pendientes: el importe queda a cuenta.</p> : (
            <table className="tabla">
              <thead><tr><th>Comprobante</th><th>Fecha</th><th>Vence</th><th className="text-right">Total</th><th className="text-right">Pendiente</th><th>Imputar</th></tr></thead>
              <tbody>
                {pendientes.map((p) => {
                  const vencida = p.vencimiento && p.vencimiento < new Date().toISOString().slice(0, 10);
                  return (
                    <tr key={p.id}>
                      <td>{p.nombre}</td><td>{fmtFecha(p.fecha)}</td><td className={vencida ? "text-red-700" : ""}>{fmtFecha(p.vencimiento)}</td>
                      <td className="text-right">{pesos(p.total)}</td><td className="text-right font-medium">{pesos(p.pendiente)}</td>
                      <td>
                        <input type="hidden" name="impComprobante" value={p.id} />
                        <CampoMonto name="impImporte" value={imputado[p.id] ?? ""} onValor={(valor) => setImputado((x) => ({ ...x, [p.id]: valor }))} className="input w-36" aria-label={`Importe a imputar a ${p.nombre}`} />
                        {err[`imp${p.id}`] && <p className="text-xs text-red-600">{err[`imp${p.id}`]}</p>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        {err.imputaciones && <p className="mt-1 text-xs text-red-600">{err.imputaciones}</p>}
        <p className="mt-2 text-sm text-gray-600">Imputado: {pesos(totalImputado)} · A cuenta: <span className={aCuenta < 0 ? "text-red-700" : ""}>{pesos(aCuenta)}</span>{aCuenta < 0 && " (lo imputado supera el total)"}</p>
      </section>

      <div className="barra-guardar"><button className="btn-primario" disabled={enviando}>{enviando ? "Guardando…" : modo === "cobranza" ? "Registrar cobranza" : "Registrar pago"}</button></div>
    </form>
  );
}

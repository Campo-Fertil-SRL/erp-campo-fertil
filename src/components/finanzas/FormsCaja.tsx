"use client";
// FB-282: movimientos de una caja desde su cuenta corriente: sacar plata imputándola (adelanto a un chofer, gasto de un
// equipo u otro gasto) o ingresar plata (desde otra cuenta o un ingreso).
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { OpcionCombo } from "@/components/Combo";
import { viajePorCtgAccion, type EstadoFin } from "@/app/(app)/finanzas-acciones";
import type { ViajeCtg } from "@/lib/viajes/tiposGasto";
import { CampoMonto } from "@/components/CampoMonto";

type Accion = (p: EstadoFin, f: FormData) => Promise<EstadoFin>;
const hoy = () => new Date().toISOString().slice(0, 10);
function useForm(accion: Accion) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (estado?.ok) ref.current?.reset(); }, [estado]);
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => enviar(f)); };
  return { estado, pendiente, ref, onSubmit };
}
const Msj = ({ e }: { e: EstadoFin }) => (e?.mensaje ? <p className={`text-sm sm:col-span-full ${e.ok ? "text-green-700" : "text-red-700"}`}>{e.mensaje}</p> : null);
const Sel = ({ name, label, op, vacio = "Seleccionar…" }: { name: string; label: string; op: OpcionCombo[]; vacio?: string }) => (
  <label className="block"><span className="etiqueta">{label}</span><select name={name} className="input" defaultValue=""><option value="">{vacio}</option>{op.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
);

export function FormSalidaCaja({ cuentaId, imputar, gasto, choferes, equipos, categoriasEquipo, proveedores, gastos, centros }: {
  cuentaId: number; imputar: Accion; gasto: Accion; choferes: OpcionCombo[]; equipos: OpcionCombo[]; categoriasEquipo: OpcionCombo[]; proveedores: OpcionCombo[]; gastos: OpcionCombo[]; centros: OpcionCombo[];
}) {
  const [destino, setDestino] = useState<"ADELANTO" | "GASTO_EQUIPO" | "GASTO">("ADELANTO");
  // FB-288: «Gastos»: tipo Peaje / Playa / Otro. Playa: el CTG busca el viaje (y su dominio); si no, dominio y chofer.
  const [tipoGasto, setTipoGasto] = useState(categoriasEquipo[0]?.valor ?? "");
  const [viaje, setViaje] = useState<ViajeCtg | null | "no" | "buscando">(null);
  const buscarViaje = async (ctg: string) => {
    if (ctg.replace(/\W/g, "").length < 3) { setViaje(null); return; }
    setViaje("buscando");
    setViaje((await viajePorCtgAccion(ctg).catch(() => null)) ?? "no");
  };
  const f1 = useForm(imputar), f2 = useForm(gasto);
  const f = destino === "GASTO" ? f2 : f1;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-gray-700">¿A qué va la plata?</span>
        {([["ADELANTO", "Adelanto a un chofer"], ["GASTO_EQUIPO", "Gastos"], ["GASTO", "Otro gasto (oficina)"]] as const).map(([k, n]) => (
          <button key={k} type="button" onClick={() => { setDestino(k); setViaje(null); }} className={destino === k ? "btn-primario" : "btn-secundario"}>{n}</button>
        ))}
      </div>
      <form key={destino} ref={f.ref} onSubmit={f.onSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-8">
        <input type="hidden" name="cuentaId" value={cuentaId} />
        {destino === "GASTO" ? <input type="hidden" name="tipo" value="GASTO" /> : <input type="hidden" name="destino" value={destino} />}
        <label className="block"><span className="etiqueta">Fecha</span><input type="date" name="fecha" defaultValue={hoy()} className="input" /></label>
        {destino === "ADELANTO" && <Sel name="choferId" label="Chofer" op={choferes} />}
        {destino === "GASTO_EQUIPO" && <>
          <label className="block"><span className="etiqueta">Tipo de gasto</span>
            <select name="tipoGasto" className="input" value={tipoGasto} onChange={(e) => { setTipoGasto(e.target.value); setViaje(null); }}>{categoriasEquipo.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select>
          </label>
          {tipoGasto === "PLAYA" ? <>
            <label className="block lg:col-span-2"><span className="etiqueta">CTG del viaje</span>
              <span className="flex gap-1"><input name="ctg" className="input" placeholder="N° de CTG" onBlur={(e) => buscarViaje(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); buscarViaje(e.currentTarget.value); } }} required />
                <button type="button" className="btn-secundario !px-2" onClick={(e) => buscarViaje((e.currentTarget.previousElementSibling as HTMLInputElement).value)}>Buscar</button></span>
            </label>
            <p className={`self-end pb-2 text-sm sm:col-span-2 lg:col-span-5 ${viaje === "no" ? "text-red-700" : "text-marca-800"}`}>
              {viaje === "buscando" ? "Buscando el viaje…" : viaje === "no" ? "No hay un viaje con ese CTG (fijate el número o cargalo primero en Viajes)." : viaje ? <>Viaje <b>{viaje.numero}</b> del {viaje.fecha.split("-").reverse().join("/")} · Dominio: <b>{[viaje.camion, viaje.acoplado].filter(Boolean).join(" + ") || "sin equipo"}</b>{viaje.chofer ? ` · Chofer: ${viaje.chofer}` : ""} · {viaje.recorrido}</> : "Escribí el CTG y te muestro el viaje con su dominio."}
            </p>
          </> : <>
            <Sel name="equipoId" label="Dominio (equipo)" op={equipos} />
            <Sel name="choferId" label="Chofer (opcional)" op={choferes} vacio="—" />
          </>}
          <Sel name="proveedorId" label="Proveedor (opcional)" op={proveedores} vacio="—" />
          <label className="block"><span className="etiqueta">N° de factura (opcional)</span><input name="numeroFactura" className="input" /></label>
        </>}
        {destino === "GASTO" && <><label className="block"><span className="etiqueta">Categoría</span><select name="categoria" className="input">{gastos.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label><label className="block"><span className="etiqueta">Centro de costo</span><select name="centroCosto" className="input" defaultValue="ADMINISTRACION"><option value="">—</option>{centros.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label></>}
        <label className="block"><span className="etiqueta">Importe</span><CampoMonto name="importe" className="input" required /></label>
        <label className="block lg:col-span-2"><span className="etiqueta">Detalle</span><input name="descripcion" className="input" required placeholder={destino === "ADELANTO" ? "Ej. adelanto para viaje a Rosario" : destino === "GASTO_EQUIPO" ? "Ej. peaje Ruta 33, playa puerto" : "Ej. librería, limpieza"} /></label>
        <button className="btn-peligro self-end" disabled={f.pendiente}>{f.pendiente ? "Guardando…" : "Sacar de la caja"}</button>
        <Msj e={f.estado} />
      </form>
      <p className="mt-2 text-xs text-gray-500">{destino === "ADELANTO" ? "Queda como adelanto en la cuenta corriente del chofer, para descontarlo en su orden de pago." : destino === "GASTO_EQUIPO" ? "Queda como gasto del equipo (resultado de camiones y rentabilidad de flota). No toca la cuenta del chofer. Si es Playa, queda también en el viaje del CTG." : "Gasto de la oficina, con su categoría y centro de costo."} Si se anula desde la caja, se anula también el adelanto o el gasto.</p>
    </div>
  );
}

export function FormEntradaCaja({ cuentaId, transferir, ingreso, otras, ingresos }: { cuentaId: number; transferir: Accion; ingreso: Accion; otras: OpcionCombo[]; ingresos: OpcionCombo[] }) {
  const [modo, setModo] = useState<"TRANSFERENCIA" | "INGRESO">(otras.length ? "TRANSFERENCIA" : "INGRESO");
  const f1 = useForm(transferir), f2 = useForm(ingreso);
  const f = modo === "TRANSFERENCIA" ? f1 : f2;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-gray-700">¿De dónde viene?</span>
        {otras.length > 0 && <button type="button" onClick={() => setModo("TRANSFERENCIA")} className={modo === "TRANSFERENCIA" ? "btn-primario" : "btn-secundario"}>De otra caja o banco</button>}
        <button type="button" onClick={() => setModo("INGRESO")} className={modo === "INGRESO" ? "btn-primario" : "btn-secundario"}>Otro ingreso</button>
      </div>
      <form key={modo} ref={f.ref} onSubmit={f.onSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="block"><span className="etiqueta">Fecha</span><input type="date" name="fecha" defaultValue={hoy()} className="input" /></label>
        {modo === "TRANSFERENCIA"
          ? <><input type="hidden" name="haciaId" value={cuentaId} /><label className="block"><span className="etiqueta">Desde</span><select name="desdeId" className="input">{otras.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label></>
          : <><input type="hidden" name="cuentaId" value={cuentaId} /><input type="hidden" name="tipo" value="INGRESO" /><label className="block"><span className="etiqueta">Categoría</span><select name="categoria" className="input">{ingresos.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label></>}
        <label className="block"><span className="etiqueta">Importe</span><CampoMonto name="importe" className="input" required /></label>
        <label className="block"><span className="etiqueta">Detalle</span><input name="descripcion" className="input" placeholder="Ej. reposición de caja" required /></label>
        <button className="btn-primario self-end" disabled={f.pendiente}>{f.pendiente ? "Guardando…" : "Ingresar a la caja"}</button>
        <Msj e={f.estado} />
      </form>
    </div>
  );
}

/** FB-283: adelantos ya cargados (sin caja) para asociar a esta caja; solo Administrador. */
export function FormAsociarAdelantos({ cuentaId, accion, desde, adelantos }: {
  cuentaId: number; accion: Accion; desde: string;
  adelantos: { id: number; numero: string; fecha: string; chofer: string; concepto: string; medio: string; importe: number; importeTxt: string }[];
}) {
  const f = useForm(accion);
  const [marcados, setMarcados] = useState<number[]>([]);
  useEffect(() => { if (f.estado?.ok) setMarcados([]); }, [f.estado]);
  const total = adelantos.filter((a) => marcados.includes(a.id)).reduce((s, a) => s + a.importe, 0);
  const todos = adelantos.length > 0 && marcados.length === adelantos.length;
  return (
    <div>
      <form className="mb-3 flex flex-wrap items-end gap-2" method="get">
        <label className="block"><span className="etiqueta">Adelantos desde</span><input type="date" name="asociarDesde" defaultValue={desde} className="input" /></label>
        <button className="btn-secundario">Buscar</button>
      </form>
      {adelantos.length === 0 ? <p className="text-sm text-gray-500">No hay adelantos sin caja desde esa fecha.</p> : (
        <form ref={f.ref} onSubmit={f.onSubmit}>
          <input type="hidden" name="cuentaId" value={cuentaId} />
          <div className="overflow-x-auto">
            <table className="tabla text-sm">
              <thead><tr><th><input type="checkbox" aria-label="Marcar todos" checked={todos} onChange={() => setMarcados(todos ? [] : adelantos.map((a) => a.id))} /></th><th>Fecha</th><th>N°</th><th>Chofer</th><th>Concepto</th><th>Medio</th><th className="text-right">Importe</th></tr></thead>
              <tbody>
                {adelantos.map((a) => (
                  <tr key={a.id} className="cursor-pointer" onClick={() => setMarcados((m) => (m.includes(a.id) ? m.filter((x) => x !== a.id) : [...m, a.id]))}>
                    <td><input type="checkbox" name="adelantoId" value={a.id} checked={marcados.includes(a.id)} readOnly /></td>
                    <td className="whitespace-nowrap">{a.fecha}</td><td>{a.numero}</td><td>{a.chofer}</td><td>{a.concepto}</td><td>{a.medio}</td>
                    <td className="text-right tabular-nums whitespace-nowrap">{a.importeTxt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button className="btn-primario" disabled={f.pendiente || !marcados.length}>{f.pendiente ? "Asociando…" : `Asociar ${marcados.length || ""} a esta caja`}</button>
            {marcados.length > 0 && <span className="text-sm text-gray-700">Total marcado: <b>{total.toLocaleString("es-AR", { style: "currency", currency: "ARS" })}</b></span>}
            <Msj e={f.estado} />
          </div>
        </form>
      )}
      <p className="mt-2 text-xs text-gray-500">Cada adelanto marcado sale de la caja con su propia fecha e importe; el adelanto no cambia. Si después anulás ese movimiento en la caja, solo se desasocia (el adelanto sigue cargado).</p>
    </div>
  );
}

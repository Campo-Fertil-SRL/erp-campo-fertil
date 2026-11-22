"use client";
import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { Combo } from "@/components/Combo";
import type { OpcionesEgreso } from "@/lib/planta/egresos";
import { buscarViajeCtgAccion, type EstadoEgreso } from "./acciones";

const n = (v?: string) => { const s = (v ?? "").trim().replace(/\s/g, ""); if (!s) return null; const t = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s; const x = Number(t); return Number.isFinite(x) ? x : null; };
const kg = (x: number) => x.toLocaleString("es-AR");
const $ = (x: number) => x.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });

/**
 * Egreso de planta (FB-184): de quién es el cereal, de qué silo(s) sale, lo de destino (se completa después) y el
 * flete cuando lo paga Campo Fértil (cálculo en vivo; el servidor vuelve a calcular todo al guardar).
 */
export function FormEgreso({ opciones: o, valores: inicial, propios, accion, cancelar, iva }: {
  opciones: OpcionesEgreso; valores: Record<string, string>; propios: Record<string, number>; accion: (p: EstadoEgreso, f: FormData) => Promise<EstadoEgreso>; cancelar: string; iva: number;
}) {
  const [estado, enviar, pend] = useActionState(accion, undefined);
  const [v, setV] = useState<Record<string, string>>(inicial);
  const err = estado?.errores ?? {};
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  // FB-236: al cargar el CTG o la carta de porte, trae los datos del viaje con ese número. Completa lo vacío y lo que
  // había traído un viaje anterior (si se cambia el número); lo escrito a mano no se toca.
  const traidos = useRef<Record<string, string>>({});
  const [avisoViaje, setAvisoViaje] = useState<string | null>(null);
  const buscarViaje = async (texto: string) => {
    if (!texto.trim()) return;
    const r = await buscarViajeCtgAccion(texto).catch(() => null);
    if (!r) { setAvisoViaje(`No hay un viaje con el CTG / remito ${texto.trim()}`); return; }
    const antes = traidos.current;
    setV((p) => {
      const q = { ...p };
      for (const [k, x] of Object.entries(r.valores)) if (!q[k] || q[k] === antes[k] || (k === "fecha" && !antes.fecha && q[k] === inicial.fecha)) q[k] = x;
      return q;
    });
    traidos.current = r.valores;
    setAvisoViaje(`Datos traídos del viaje ${r.viaje} (salida, llegada, transporte, destino…). Revisalos.`);
  };
  const titular = o.titulares.find((t) => t.valor === v.titularId);
  const acopioDe = titular && !titular.interno ? titular.valor : "";
  // Stock disponible de ese cereal y dueño en cada silo (al editar, se suma lo que ya tenía este egreso)
  const disponible = (siloId: string) => o.stock.filter((s) => s.productoId === v.productoId && s.siloId === siloId && s.acopioDe === acopioDe).reduce((a, s) => a + s.kg, 0) + (propios[siloId] ?? 0);
  const directo = v.directo === "1";
  const conStock = v.productoId && v.titularId ? o.silos.filter((s) => disponible(s.valor) > 0 || (n(v[`silo_${s.valor}`]) ?? 0) > 0) : [];
  const sumaSilos = o.silos.reduce((a, s) => a + (n(v[`silo_${s.valor}`]) ?? 0), 0);
  const netos = n(v.kgNetos);
  const toneladas = (n(v.kgDescargados) ?? netos ?? 0) / 1000;
  const neto = n(v.tarifaFlete) !== null ? Math.round(n(v.tarifaFlete)! * toneladas * 100) / 100 : null;
  const ivaFlete = neto !== null ? Math.round(neto * iva) / 100 : null;
  const dif = n(v.kgAplicados) !== null && n(v.kgDescargados) !== null ? n(v.kgAplicados)! - n(v.kgDescargados)! : null;

  const Campo = ({ k, label, tipo = "text", ph, modo, ancho, alSalir }: { k: string; label: string; tipo?: string; ph?: string; modo?: "decimal" | "numeric"; ancho?: string; alSalir?: (x: string) => void }) => (
    <label className={`block ${ancho ?? ""}`}><span className="etiqueta">{label}</span>
      <input name={k} type={tipo} inputMode={modo} placeholder={ph} value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} onBlur={alSalir ? (e) => alSalir(e.target.value) : undefined} className={`input ${err[k] ? "!border-red-400" : ""}`} />
      {err[k] && <span className="mt-1 block text-xs text-red-700">{err[k]}</span>}
    </label>
  );
  const Dato = ({ t, children }: { t: string; children: React.ReactNode }) => <div><p className="etiqueta">{t}</p><p className="rounded-md bg-gray-50 px-3 py-2 text-sm font-medium">{children}</p></div>;

  return (
    <form action={enviar} className="space-y-4">
      {estado?.mensaje && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</div>}
      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="px-1 text-sm font-semibold">Egreso</legend>
        {Campo({ k: "fecha", label: "Fecha *", tipo: "date" })}
        <label className="block"><span className="etiqueta">Cereal *</span>
          <select name="productoId" value={v.productoId ?? ""} onChange={(e) => set("productoId", e.target.value)} className={`input ${err.productoId ? "!border-red-400" : ""}`}>
            <option value="">Seleccionar…</option>{o.cereales.map((x) => <option key={x.valor} value={x.valor}>{x.etiqueta}</option>)}
          </select>{err.productoId && <span className="mt-1 block text-xs text-red-700">{err.productoId}</span>}
        </label>
        <div className="lg:col-span-2"><Combo id="titularId" name="titularId" label="De quién es el cereal (titular de la carta de porte)" opciones={o.titulares} valor={v.titularId ?? ""} onChange={(x) => set("titularId", x)} requerido error={err.titularId} /></div>
        {Campo({ k: "romaneo", label: "N° de romaneo" })}
        {Campo({ k: "cartaPorte", label: "Carta de porte / remito", alSalir: buscarViaje })}
        {Campo({ k: "ctg", label: "CTG (trae los datos del viaje)", alSalir: buscarViaje })}
        <label className="block"><span className="etiqueta">Contrato de venta (N°)</span>
          <input name="contrato" list="contratos-cereal" value={v.contrato ?? ""} onChange={(e) => set("contrato", e.target.value)} className="input" placeholder="si lo sabés" />
          <datalist id="contratos-cereal">{o.contratos.filter((c) => !v.productoId || c.productoId === v.productoId).map((c) => <option key={c.numero} value={c.numero}>{c.comprador}</option>)}</datalist>
          <span className="mt-1 block text-xs text-gray-500">Con el N°, va a ese contrato; sin él, se aplica solo</span>
        </label>
        {avisoViaje && <p className={`text-sm lg:col-span-4 ${avisoViaje.startsWith("No hay") ? "text-amber-700" : "text-green-800"}`}>{avisoViaje}</p>}
        <label className="flex items-center gap-2 self-end pb-2 text-sm lg:col-span-4"><input type="checkbox" name="directo" value="1" checked={directo} onChange={(e) => set("directo", e.target.checked ? "1" : "")} className="h-4 w-4 accent-marca-600" /> <b>Directo</b>: no pasó por la planta (no descuenta stock)</label>
      </fieldset>

      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="px-1 text-sm font-semibold">Kilos que salen</legend>
        {Campo({ k: "kgNetos", label: "Kg netos (salen de planta) *", modo: "numeric" })}
        {Campo({ k: "kgDeclarados", label: "Kg declarados", modo: "numeric" })}
        {Campo({ k: "humedad", label: "Humedad % al egreso", modo: "decimal" })}
        {Campo({ k: "ph", label: "PH", modo: "decimal" })}
        {!directo && (
          <div className="sm:col-span-2 lg:col-span-4">
            <p className="etiqueta">De qué silo sale (kg de cada uno) *</p>
            {/* Solo los silos con stock de ese cereal y dueño (o que ya tienen kg cargados en este egreso) */}
            {!(v.productoId && v.titularId) && <p className="text-sm text-gray-600">Elegí el cereal y de quién es para ver los silos con stock.</p>}
            {v.productoId && v.titularId && !conStock.length && <p className="text-sm text-red-700">No hay stock de ese cereal y dueño en ningún silo.</p>}
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {conStock.map((s) => {
                const disp = v.productoId && v.titularId ? disponible(s.valor) : null;
                return (
                  <label key={s.valor} className="block rounded-md border border-gray-200 p-2">
                    <span className="text-sm font-medium">{s.etiqueta}</span>
                    <input name={`silo_${s.valor}`} inputMode="numeric" value={v[`silo_${s.valor}`] ?? ""} onChange={(e) => set(`silo_${s.valor}`, e.target.value)} placeholder="kg" className="input mt-1" />
                    {disp !== null && <span className={`mt-1 block text-xs ${disp - (n(v[`silo_${s.valor}`]) ?? 0) < 0 ? "text-red-700" : "text-gray-500"}`}>Hay {(disp / 1000).toLocaleString("es-AR", { maximumFractionDigits: 3 })} t de ese cereal y dueño</span>}
                  </label>
                );
              })}
            </div>
            <p className={`mt-1 text-xs ${netos !== null && sumaSilos !== netos ? "text-amber-700" : "text-gray-600"}`}>Suma de los silos: {kg(sumaSilos)} kg{netos !== null ? ` · netos ${kg(netos)} kg` : ""}</p>
            {err.silos && <p className="mt-1 text-xs text-red-700">{err.silos}</p>}
          </div>
        )}
        <div className="sm:col-span-2 lg:col-span-4">{Campo({ k: "observaciones", label: "Observaciones" })}</div>
      </fieldset>

      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="px-1 text-sm font-semibold">Transporte y destino</legend>
        {Campo({ k: "transporte", label: "Transporte" })}
        {Campo({ k: "chofer", label: "Chofer" })}
        {Campo({ k: "patente", label: "Patente" })}
        {Campo({ k: "destino", label: "Destino" })}
        {Campo({ k: "localidad", label: "Localidad" })}
        {Campo({ k: "remitenteComercial", label: "Remitente comercial" })}
        {Campo({ k: "cupo", label: "Cupo" })}
        {Campo({ k: "entregador", label: "Entregador" })}
      </fieldset>

      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="px-1 text-sm font-semibold">En destino (se completa después)</legend>
        {Campo({ k: "kgDescargados", label: "Kg descargados en destino (desc. puerto)", modo: "numeric" })}
        {Campo({ k: "kgAplicados", label: "Kg aplicados (con merma por manipuleo o factor)", modo: "numeric" })}
        <Dato t="Diferencia (aplicados − descargados)">{dif === null ? "—" : `${dif > 0 ? "+" : ""}${kg(dif)} kg`}</Dato>
        {Campo({ k: "humedadDescarga", label: "Humedad % de descarga", modo: "decimal" })}
        {Campo({ k: "phDescarga", label: "PH en destino", modo: "decimal" })}
        {Campo({ k: "proteina", label: "Proteína %", modo: "decimal" })}
        {Campo({ k: "factor", label: "Factor % (según el análisis del camión)", modo: "decimal" })}
        <div className="sm:col-span-2 lg:col-span-4">{Campo({ k: "obsDescarga", label: "Observaciones del análisis" })}</div>
      </fieldset>

      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="px-1 text-sm font-semibold">Flete (si lo paga Campo Fértil)</legend>
        {Campo({ k: "km", label: "Km", modo: "numeric" })}
        {Campo({ k: "tarifaFlete", label: "Tarifa $ por tonelada", modo: "decimal" })}
        <Dato t={`Neto (tarifa × ${toneladas.toLocaleString("es-AR", { maximumFractionDigits: 3 })} t ${n(v.kgDescargados) !== null ? "descargadas" : "netas"})`}>{neto === null ? "—" : $(neto)}</Dato>
        <Dato t={`IVA ${iva} % · Total`}>{neto === null ? "—" : `${$(ivaFlete!)} · ${$(neto + ivaFlete!)}`}</Dato>
        {Campo({ k: "otrosFlete", label: "Otros $", modo: "decimal" })}
        {Campo({ k: "facturaFlete", label: "N° de factura del flete" })}
        {Campo({ k: "vtoFacturaFlete", label: "Vencimiento de la factura", tipo: "date" })}
      </fieldset>

      <div className="barra-guardar">
        <button className="btn-primario" disabled={pend}>{pend ? "Guardando…" : "Guardar egreso"}</button>
        <Link href={cancelar} className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}

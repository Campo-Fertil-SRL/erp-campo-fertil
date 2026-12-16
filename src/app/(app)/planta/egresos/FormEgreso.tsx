"use client";
import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { Combo } from "@/components/Combo";
import type { OpcionesEgreso } from "@/lib/planta/egresos";
import { buscarViajeCtgAccion, type EstadoEgreso } from "./acciones";
import { TraerArca } from "@/components/planta/TraerArca";
import { ServiciosComprador } from "./ServiciosComprador";
import { mermaPropuesta } from "@/lib/planta/calculos";

const n = (v?: string) => { const s = (v ?? "").trim().replace(/\s/g, ""); if (!s) return null; const t = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s; const x = Number(t); return Number.isFinite(x) ? x : null; };
const kg = (x: number) => x.toLocaleString("es-AR");
const $ = (x: number) => x.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });

/**
 * Egreso de planta (FB-184): de quién es el cereal, de qué silo(s) sale, lo de destino (se completa después) y el
 * flete cuando lo paga Campo Fértil (cálculo en vivo; el servidor vuelve a calcular todo al guardar).
 */
export interface ContratoPendiente { numero: string; productoId: string; compradorId: string; comprador: string; saldo: number }

export function FormEgreso({ opciones: o, valores: inicial, propios, accion, cancelar, iva, pendientes = [], servicios = null }: {
  /** FB-424: servicios del comprador ya guardados (al editar) */ servicios?: { concepto: string; calculo: string; precio: string; moneda: string; cantidad: string; puntos: string; factura: string }[] | null;
  /** FB-256: contratos con saldo (lo que les falta entregar) */ pendientes?: ContratoPendiente[];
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
  // FB-428: merma en destino con la tabla del cereal (humedad de descarga → merma %, más volátil, manipuleo y zaranda)
  const cereal = o.cereales.find((c) => c.valor === v.productoId);
  const reglas = cereal?.reglas ?? null;
  const mermaDest = n(v.kgDescargados) !== null && n(v.humedadDescarga) !== null && reglas?.tabla.length ? mermaPropuesta(n(v.kgDescargados)!, n(v.humedadDescarga), null, null, reglas) : null;
  const aplicadosTabla = mermaDest ? n(v.kgDescargados)! - mermaDest.kg : null;
  const kgAplic = n(v.kgAplicados) ?? aplicadosTabla;
  const dif = kgAplic !== null && n(v.kgDescargados) !== null ? kgAplic - n(v.kgDescargados)! : null;
  // FB-256: a quién se entrega y contratos pendientes de ese cereal (y comprador)
  const norm = (s?: string) => (s ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^0+/, "");
  const delCereal = pendientes.filter((c) => !v.productoId || c.productoId === v.productoId);
  const opcionesContrato = delCereal.filter((c) => !v.compradorId || c.compradorId === v.compradorId);
  const elegido = pendientes.find((c) => norm(c.numero) === norm(v.contrato));
  const tnEgreso = (n(v.kgAplicados) ?? n(v.kgDescargados) ?? n(v.kgNetos) ?? 0) / 1000;
  const sobra = elegido ? Math.round((tnEgreso - elegido.saldo) * 1000) / 1000 : 0;
  const [preguntar, setPreguntar] = useState(false);
  // Al editar un egreso que ya tenía contrato, la pregunta ya se respondió (si cambia el contrato, se vuelve a preguntar)
  const [respondido, setRespondido] = useState(!!inicial.contrato);
  const tnf = (x: number) => x.toLocaleString("es-AR", { maximumFractionDigits: 2 });
  const compradores = o.titulares.filter((t) => !t.interno);

  const Campo = ({ k, label, tipo = "text", ph, modo, ancho, alSalir }: { k: string; label: string; tipo?: string; ph?: string; modo?: "decimal" | "numeric"; ancho?: string; alSalir?: (x: string) => void }) => (
    <label className={`block ${ancho ?? ""}`}><span className="etiqueta">{label}</span>
      <input name={k} type={tipo} inputMode={modo} placeholder={ph} value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} onBlur={alSalir ? (e) => alSalir(e.target.value) : undefined} className={`input ${err[k] ? "!border-red-400" : ""}`} />
      {err[k] && <span className="mt-1 block text-xs text-red-700">{err[k]}</span>}
    </label>
  );
  const Dato = ({ t, children }: { t: string; children: React.ReactNode }) => <div><p className="etiqueta">{t}</p><p className="rounded-md bg-gray-50 px-3 py-2 text-sm font-medium">{children}</p></div>;

  return (
    <form action={enviar} className="space-y-4" onSubmit={(e) => {
      // FB-256: si las toneladas pasan lo que le queda al contrato, antes de guardar se pregunta a cuál va lo que sobra
      // FB-397: ya no se pregunta por lo que sobra: el egreso se aplica al liquidar el contrato (eligiendo las CTG)
    }}>
      {preguntar && elegido && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-label="Lo que sobra del contrato">
          <div className="tarjeta w-full max-w-lg space-y-3 p-5">
            <h2 className="font-semibold">El egreso pasa lo que le queda al contrato</h2>
            <p className="text-sm">Este egreso tiene <b>{tnf(tnEgreso)} t</b> y al contrato <b>{elegido.numero}</b> le faltan <b>{tnf(elegido.saldo)} t</b>. ¿A qué contrato van las <b>{tnf(sobra)} t</b> que sobran?</p>
            <div className="space-y-1">
              {delCereal.filter((c) => c.numero !== elegido.numero).map((c) => (
                <button key={c.numero} type="button" className="btn-secundario w-full justify-start text-left" onClick={() => { set("contratoExcedente", c.numero); setRespondido(true); setPreguntar(false); }}>{c.numero} · {c.comprador} · faltan {tnf(c.saldo)} t</button>
              ))}
              <button type="button" className="btn-secundario w-full justify-start text-left" onClick={() => { set("contratoExcedente", ""); setRespondido(true); setPreguntar(false); }}>Que quede pendiente de aplicar</button>
            </div>
            <p className="text-xs text-gray-500">Después tocá «Guardar egreso» de nuevo.</p>
            <button type="button" className="text-sm text-gray-600 underline" onClick={() => setPreguntar(false)}>Volver al egreso</button>
          </div>
        </div>
      )}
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
        {Campo({ k: "ctg", label: "CTG (trae los datos del viaje; o «Traer de ARCA»)", alSalir: buscarViaje })}
        {/* FB-285: con el CTG, trae de ARCA lo de la carta de porte (y, cuando el comprador confirmó, los kg descargados) */}
        <TraerArca ctg={v.ctg ?? ""} uso="egreso" valores={v} aplicar={(x) => setV((p) => ({ ...p, ...x }))}
          nombre={(k, x) => (k === "productoId" ? o.cereales.find((c) => c.valor === x)?.etiqueta : k === "titularId" || k === "compradorId" ? o.titulares.find((c) => c.valor === x)?.etiqueta : undefined) ?? x} />
        <div className="lg:col-span-2"><Combo id="compradorId" name="compradorId" label="Se le entrega a (comprador)" opciones={compradores} valor={v.compradorId ?? ""} onChange={(x) => { set("compradorId", x); if (elegido && x && elegido.compradorId !== x) set("contrato", ""); }} error={err.compradorId} /></div>
        <label className="block lg:col-span-2"><span className="etiqueta">Contrato de venta (referencia: se aplica al liquidar)</span>
          <select name="contrato" value={elegido ? elegido.numero : v.contrato ?? ""} onChange={(e) => { const c = pendientes.find((x) => x.numero === e.target.value); set("contrato", e.target.value); if (c) set("compradorId", c.compradorId); set("contratoExcedente", ""); setRespondido(false); }} className="input">
            <option value="">Sin contrato</option>
            {opcionesContrato.map((c) => <option key={c.numero} value={c.numero}>{c.numero} · {c.comprador} · faltan {tnf(c.saldo)} t</option>)}
            {v.contrato && !elegido && <option value={v.contrato}>{v.contrato} (sin saldo o de otro cereal)</option>}
          </select>
          {!v.productoId && <span className="mt-1 block text-xs text-gray-500">Elegí el cereal para ver sus contratos</span>}
          <span className="mt-1 block text-xs text-gray-500">La CTG queda pendiente de liquidar: se aplica al contrato cuando cargás su liquidación.</span>
        </label>
        <input type="hidden" name="contratoExcedente" value={v.contratoExcedente ?? ""} />
        {avisoViaje && <p className={`text-sm lg:col-span-4 ${avisoViaje.startsWith("No hay") ? "text-amber-700" : "text-green-800"}`}>{avisoViaje}</p>}
        <label className="flex items-center gap-2 self-end pb-2 text-sm lg:col-span-4"><input type="checkbox" name="directo" value="1" checked={directo} onChange={(e) => set("directo", e.target.checked ? "1" : "")} className="h-4 w-4 accent-marca-600" /> <b>Directo</b>: no pasó por la planta (no descuenta stock)</label>
        {/* FB-355: directo de cereal propio: de qué campo, lote y campaña sale (genera la cosecha) */}
        {directo && titular?.interno && (<>
          <label className="block"><span className="etiqueta">Campo de donde sale</span><select name="campoId" value={v.campoId ?? ""} onChange={(e) => { set("campoId", e.target.value); set("loteId", ""); }} className={`input ${err.campoId ? "!border-red-400" : ""}`}><option value="">—</option>{o.campos.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select>{err.campoId && <span className="text-xs text-red-600">{err.campoId}</span>}</label>
          <label className="block"><span className="etiqueta">Lote</span><select name="loteId" value={v.loteId ?? ""} onChange={(e) => set("loteId", e.target.value)} disabled={!v.campoId} className={`input ${err.loteId ? "!border-red-400" : ""}`}><option value="">— Elegí el lote —</option>{o.lotes.filter((l) => l.campoId === v.campoId).map((l) => <option key={l.valor} value={l.valor}>{l.etiqueta}</option>)}</select>{err.loteId && <span className="text-xs text-red-600">{err.loteId}</span>}</label>
          <label className="block"><span className="etiqueta">Campaña</span><select name="campaniaId" value={v.campaniaId ?? ""} onChange={(e) => set("campaniaId", e.target.value)} className="input"><option value="">— La del cultivo del lote —</option>{o.campanias.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
          <p className="self-end pb-2 text-xs text-gray-500">Con campo y lote, este egreso registra la <b>cosecha</b> (destino: el comprador). Si la misma entrega también está como ingreso directo (mismo CTG), la cosecha es una sola.</p>
        </>)}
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
        <label className="block"><span className="etiqueta">Kg aplicados (con merma)</span>
          <input name="kgAplicados" inputMode="numeric" value={v.kgAplicados ?? ""} placeholder={aplicadosTabla !== null ? `${kg(aplicadosTabla)} (según la tabla)` : ""} onChange={(e) => set("kgAplicados", e.target.value)} className={`input ${err.kgAplicados ? "!border-red-400" : ""}`} />
          {err.kgAplicados && <span className="mt-1 block text-xs text-red-700">{err.kgAplicados}</span>}
          {aplicadosTabla !== null && v.kgAplicados && n(v.kgAplicados) !== aplicadosTabla && <button type="button" className="mt-1 text-xs text-marca-700 underline" onClick={() => set("kgAplicados", String(aplicadosTabla))}>Usar los de la tabla: {kg(aplicadosTabla)} kg</button>}
        </label>
        <Dato t="Diferencia (aplicados − descargados)">{dif === null ? "—" : `${dif > 0 ? "+" : ""}${kg(dif)} kg`}</Dato>
        {Campo({ k: "humedadDescarga", label: "Humedad % de descarga", modo: "decimal" })}
        {/* FB-428: los puntos (merma %) que da la tabla del cereal para esa humedad */}
        <Dato t={`Merma según la tabla de ${cereal?.etiqueta ?? "el cereal"}`}>{!reglas?.tabla.length ? (v.productoId ? "El cereal no tiene tabla de merma por humedad" : "—") : !mermaDest ? "Cargá los kg descargados y la humedad" : <>
          {String(mermaDest.detalle.humedad).replace(".", ",")} puntos por humedad{mermaDest.detalle.buscada !== null && reglas.base !== null ? ` (${String(mermaDest.detalle.buscada).replace(".", ",")} % sobre base ${String(reglas.base).replace(".", ",")} %)` : ""}
          {[["volátil", mermaDest.detalle.volatil], ["manipuleo", mermaDest.detalle.manipuleo], ["zaranda", mermaDest.detalle.zaranda]].filter(([, x]) => Number(x) > 0).map(([t, x]) => ` + ${String(x).replace(".", ",")} ${t}`).join("")}
          {` = ${String(Math.round(mermaDest.detalle.total * 1000) / 1000).replace(".", ",")} % → ${kg(mermaDest.kg)} kg`}
        </>}</Dato>
        {Campo({ k: "phDescarga", label: "PH en destino", modo: "decimal" })}
        {Campo({ k: "proteina", label: "Proteína %", modo: "decimal" })}
        {Campo({ k: "factor", label: "Factor % (según el análisis del camión)", modo: "decimal" })}
        <div className="sm:col-span-2 lg:col-span-4">{Campo({ k: "obsDescarga", label: "Observaciones del análisis" })}</div>
      </fieldset>

      <ServiciosComprador key={v.compradorId ?? ""} comprador={o.titulares.find((t) => t.valor === v.compradorId)?.etiqueta ?? ""} error={err.servicios}
        precios={o.preciosComprador.filter((p) => String(p.compradorId) === v.compradorId)} humedadBase={v.productoId ? o.humedadBase[v.productoId] ?? null : null}
        inicial={v.compradorId && v.compradorId === inicial.compradorId ? servicios : null}
        datos={{ productoId: v.productoId ? Number(v.productoId) : null, kgNetos: n(v.kgNetos), kgDescargados: n(v.kgDescargados), kgAplicados: kgAplic, humedadDescarga: n(v.humedadDescarga) }} />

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

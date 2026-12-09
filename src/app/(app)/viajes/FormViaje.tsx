"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import type { OpcionesViaje } from "@/lib/viajes/consultas";
import { crearRapidoAccion, sugerirKmAccion, sugerirTarifasAccion, type EstadoAccion } from "./acciones";
import { Combo, type OpcionCombo } from "@/components/Combo";
import { pesos } from "@/lib/formato";
import { CampoMonto } from "@/components/CampoMonto";
import { completarFletero, elegirDeFletero, valorElegido } from "@/lib/viajes/fleteroAuto";
import { ElegirDeFletero } from "@/components/ElegirDeFletero";

type Props = {
  accion: (p: EstadoAccion, f: FormData) => Promise<EstadoAccion>;
  opciones: OpcionesViaje;
  valores: Record<string, string>;
  cancelarHref: string;
};

const MOD_TARIFA = [
  { valor: "POR_TONELADA", etiqueta: "$ por tonelada" },
  { valor: "POR_VIAJE", etiqueta: "$ por viaje" },
];
const MOD_CHOFER = MOD_TARIFA; // la tarifa del chofer es un monto; el % de comisión se aplica en la liquidación (FB-033)

/** Número escrito como 1.234,5 o 1234.5 */
function n(x: string | undefined): number | null {
  const t = (x ?? "").trim();
  if (!t) return null;
  const v = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(v) ? v : null;
}

export function FormViaje({ accion, opciones, valores, cancelarHref }: Props) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const [v, setV] = useState<Record<string, string>>(estado?.valores ?? valores);
  const [sugeridas, setSugeridas] = useState<Record<string, boolean>>({});
  const [, iniciar] = useTransition();
  const err = estado?.errores ?? {};
  // Clientes, productos, lugares y fleteros creados en el momento desde este viaje
  const [extras, setExtras] = useState<{ clientes: OpcionCombo[]; productos: OpcionCombo[]; lugares: OpcionCombo[]; fleteros: OpcionCombo[] }>({ clientes: [], productos: [], lugares: [], fleteros: [] });
  const nombreFletero = (id: string) => opciones.transportistas.find((x) => x.valor === id)?.etiqueta ?? "";
  const listas = { clientes: [...opciones.clientes, ...extras.clientes], productos: [...opciones.productos, ...extras.productos], lugares: [...opciones.lugares, ...extras.lugares], fleteros: [...opciones.transportistas, ...extras.fleteros] };
  const crearCon = (tipo: "cliente" | "producto" | "lugar" | "fletero", lista: keyof typeof extras) => async (texto: string) => {
    const r = await crearRapidoAccion(tipo, texto);
    if (r.ok) setExtras((e) => ({ ...e, [lista]: e[lista].some((x) => x.valor === r.opcion.valor) ? e[lista] : [...e[lista], r.opcion] }));
    return r;
  };

  useEffect(() => {
    if (estado?.valores) setV(estado.valores);
  }, [estado]);

  const CF = { fletero: "transportistaId", chofer: "fleteroChofer", cuil: "fleteroChoferCuil", dominio: "fleteroDominio", acoplado: "fleteroAcoplado" };
  const elegir = (que: "choferes" | "equipos") => (val: string) => setV((p) => elegirDeFletero(p, val, que, opciones.datosFleteros, CF));
  const set = (k: string, val: string) =>
    setV((prev) => {
      const nv = { ...prev, [k]: val };
      // Equipo y chofer relacionados: el equipo trae su chofer y el chofer su equipo asignado (FB-345: siempre, si tiene uno).
      // FB-358: solo completa el otro si está vacío (un viaje viejo puede haberse hecho con otro equipo o chofer)
      if (k === "unidadId" && !prev.choferId) nv.choferId = opciones.unidades.find((u) => u.valor === val)?.chofer || "";
      if (k === "choferId" && !prev.unidadId) nv.unidadId = opciones.choferes.find((c) => c.valor === val)?.unidad || "";
      // FB-345: fletero ↔ chofer ↔ dominio (como en la orden de carga)
      if (nv.tipoTransporte === "CONTRATADO") completarFletero(nv, k, opciones.datosFleteros, CF);
      return nv;
    });
  const tocar = (k: string, val: string) => {
    set(k, val);
    setSugeridas((s) => ({ ...s, [k]: false }));
  };

  // Tarifas sugeridas (último viaje igual): solo completan campos vacíos.
  const clave = [v.clienteId, v.origenId, v.destinoId, v.choferId].join("|");
  useEffect(() => {
    if (!v.clienteId && !v.choferId) return;
    const t = setTimeout(() =>
      iniciar(async () => {
        const r = await sugerirTarifasAccion({ fecha: v.fecha ?? "", clienteId: v.clienteId ?? "", origenId: v.origenId ?? "", destinoId: v.destinoId ?? "", productoId: v.productoId ?? "", choferId: v.choferId ?? "" });
        const marcas: Record<string, boolean> = {};
        setV((prev) => {
          const nv = { ...prev };
          const poner = (pref: string, s?: { modalidad: string; valor: string }) => {
            if (!s || prev[`${pref}Valor`]) return;
            nv[`${pref}Modalidad`] = s.modalidad;
            nv[`${pref}Valor`] = s.valor;
            marcas[`${pref}Valor`] = true;
          };
          poner("tarifaCliente", r.cliente);
          poner("tarifaFletero", r.fletero);
          poner("tarifaChofer", r.chofer);
          return nv;
        });
        setSugeridas((s) => ({ ...s, ...marcas }));
      }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);

  // Km del recorrido (FB-100): al elegir origen y destino se proponen los guardados, si el campo está vacío
  useEffect(() => {
    if (!v.origenId || !v.destinoId || v.origenId === v.destinoId) return;
    let vigente = true;
    sugerirKmAccion(v.origenId, v.destinoId).then((km) => {
      if (!vigente || km === null) return;
      setV((prev) => (prev.kmCargados ? prev : { ...prev, kmCargados: String(km) }));
      setSugeridas((s) => ({ ...s, kmCargados: true }));
    });
    return () => { vigente = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.origenId, v.destinoId]);

  const contratado = v.tipoTransporte === "CONTRATADO";
  const tnO = n(v.toneladas);
  const tnD = n(v.toneladasDestino);
  const tnAforo = v.aforo === "1" ? n(v.toneladasAforo) : null; // FB-144
  const tnBase = tnAforo !== null && tnAforo > 0 ? tnAforo : tnD ?? tnO;
  const dif = tnO !== null && tnD !== null ? tnD - tnO : null;
  const calc = (mod: string | undefined, valor: string | undefined, facturacion: number | null) => {
    const val = n(valor);
    if (val === null || !mod) return null;
    if (mod === "POR_VIAJE" || mod === "VIAJE") return val;
    if (mod === "FACTURACION") return facturacion === null ? null : (facturacion * val) / 100;
    return tnBase === null ? null : tnBase * val;
  };
  const impCliente = calc(v.tarifaClienteModalidad || "POR_TONELADA", v.tarifaClienteValor, null);
  const impFletero = calc(v.tarifaFleteroModalidad || "POR_TONELADA", v.tarifaFleteroValor, null);
  const impChofer = calc(v.tarifaChoferModalidad || "POR_TONELADA", v.tarifaChoferValor, null);

  const Sel = ({ k, label, lista, req, crear }: { k: string; label: string; lista: { valor: string; etiqueta: string }[]; req?: boolean; crear?: (t: string) => ReturnType<ReturnType<typeof crearCon>> }) => (
    <Combo id={k} name={k} label={label} opciones={lista} valor={v[k] ?? ""} onChange={(val) => tocar(k, val)} requerido={req} error={err[k]} onCrear={crear} />
  );
  const Inp = ({ k, label, tipo = "text", req, ph, modo, lista }: { k: string; label: string; tipo?: string; req?: boolean; ph?: string; modo?: "decimal" | "numeric"; lista?: string }) => (
    <div>
      <label className="etiqueta" htmlFor={k}>{label} {req && <span className="text-red-500">*</span>}</label>
      <input id={k} name={k} type={tipo} inputMode={modo} placeholder={ph} list={lista} autoComplete={lista ? "off" : undefined} value={v[k] ?? ""} onChange={(e) => tocar(k, e.target.value)} className={`input ${err[k] ? "!border-red-400" : ""}`} />
      {err[k] && <p className="mt-1 text-xs text-red-600">{err[k]}</p>}
    </div>
  );
  const Tarifa = ({ pref, titulo, modos, importe, ayuda }: { pref: string; titulo: string; modos: { valor: string; etiqueta: string }[]; importe: number | null; ayuda: string }) => (
    <div className="rounded-md border border-gray-200 p-3">
      <p className="mb-2 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-800">{titulo}</p>
      <div className="grid grid-cols-2 gap-2">
        <select aria-label={`Modalidad ${titulo}`} name={`${pref}Modalidad`} value={v[`${pref}Modalidad`] || modos[0].valor} onChange={(e) => tocar(`${pref}Modalidad`, e.target.value)} className="input">
          {modos.map((m) => <option key={m.valor} value={m.valor}>{m.etiqueta}</option>)}
        </select>
        <CampoMonto aria-label={titulo} id={`${pref}Valor`} name={`${pref}Valor`} placeholder="Valor" value={v[`${pref}Valor`] ?? ""} onValor={(valor) => tocar(`${pref}Valor`, valor)} className={`input ${err[`${pref}Valor`] ? "!border-red-400" : ""}`} />
      </div>
      {err[`${pref}Valor`] && <p className="mt-1 text-xs text-red-600">{err[`${pref}Valor`]}</p>}
      <p className="mt-2 text-sm">Importe neto (sin IVA): <b>{importe === null ? "—" : pesos(importe)}</b>{sugeridas[`${pref}Valor`] && <span className="ml-2 rounded bg-acento-50 px-1.5 py-0.5 text-xs text-acento-700">{pref === "tarifaChofer" ? "sugerida (último viaje o tarifa cliente)" : "sugerida (último viaje)"}</span>}</p>
      <p className="text-xs text-gray-500">{ayuda}</p>
    </div>
  );

  return (
    <form action={enviar} className="space-y-5">
      {estado?.mensaje && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</div>}
      <input type="hidden" name="viajeIdaId" value={v.viajeIdaId ?? ""} />
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-800">Carga</legend>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Inp({ k: "fecha", label: "Fecha", tipo: "date", req: true })}
          {Sel({ k: "clienteId", label: "Cliente", lista: listas.clientes, req: true, crear: crearCon("cliente", "clientes") })}
          {Sel({ k: "productoId", label: "Producto", lista: listas.productos, crear: crearCon("producto", "productos") })}
          {Sel({ k: "origenId", label: "Origen", lista: listas.lugares, req: true, crear: crearCon("lugar", "lugares") })}
          {Sel({ k: "destinoId", label: "Destino", lista: listas.lugares, req: true, crear: crearCon("lugar", "lugares") })}
          <div>
            {Inp({ k: "cartaPorte", label: v.movimientoInterno === "1" ? "RTO interno" : "CTG / N° de remito", ph: v.movimientoInterno === "1" ? "Se asigna solo al guardar (ej. 2026-01)" : "N° de carta de porte o remito" })}
            {/* FB-132 y FB-131 */}
            <div className="mt-2 flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-1.5"><input type="checkbox" name="movimientoInterno" value="1" checked={v.movimientoInterno === "1"} onChange={(e) => tocar("movimientoInterno", e.target.checked ? "1" : "")} className="h-4 w-4 accent-marca-600" /> Movimiento interno</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" name="aforo" value="1" checked={v.aforo === "1"} onChange={(e) => tocar("aforo", e.target.checked ? "1" : "")} className="h-4 w-4 accent-marca-600" /> Se afora</label>
              {/* FB-167: descarga en nuestra planta: se ofrece al cargar el ingreso a planta (del mismo cereal) */}
              <label className="flex items-center gap-1.5"><input type="checkbox" name="vaAPlanta" value="1" checked={v.vaAPlanta === "1"} onChange={(e) => tocar("vaAPlanta", e.target.checked ? "1" : "")} className="h-4 w-4 accent-marca-600" /> Ingreso en planta</label>
            </div>
            {v.movimientoInterno === "1" && <p className="mt-1 text-xs text-gray-500">No se factura ni suma como ingreso. Si no tiene número, al guardar toma el próximo del talonario interno del año.</p>}
          </div>
          <div>
            {Inp({ k: "kmCargados", label: "Km CTG/RTO", modo: "numeric", ph: "Se proponen los del recorrido" })}
            {sugeridas.kmCargados && v.kmCargados && <p className="mt-1 text-xs text-marca-700">Km guardados de este recorrido: podés cambiarlos.</p>}
          </div>
          {Inp({ k: "kmReales", label: "Km reales", modo: "numeric", ph: "Los recorridos de verdad" })}
          {Inp({ k: "toneladas", label: "Toneladas en origen", modo: "decimal", ph: "Ej. 30,50 (hasta 4 decimales)" })}
          {Inp({ k: "toneladasDestino", label: "Toneladas en destino", modo: "decimal", ph: "Al descargar" })}
          {v.aforo === "1" && (
            <div>
              {Inp({ k: "toneladasAforo", label: "Toneladas de aforo", modo: "decimal", ph: "A cuántas toneladas se afora" })}
              <p className="mt-1 text-xs text-marca-700">El monto al cliente y al chofer/fletero se calcula sobre estas toneladas (en lugar de las reales).</p>
            </div>
          )}
          <div>
            <p className="etiqueta">Diferencia destino − origen</p>
            <p className={`rounded-md bg-gray-50 px-3 py-2 text-sm ${dif !== null && dif < 0 ? "text-red-700" : ""}`}>
              {dif === null ? "—" : `${dif.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} t`}
            </p>
          </div>
        </div>
      </fieldset>

      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-800">Transporte</legend>
        <div className="mb-3 flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-1"><input type="radio" name="tipoTransporte" value="PROPIO" checked={!contratado} onChange={() => tocar("tipoTransporte", "PROPIO")} /> Equipo propio</label>
          <label className="flex items-center gap-1"><input type="radio" name="tipoTransporte" value="CONTRATADO" checked={contratado} onChange={() => tocar("tipoTransporte", "CONTRATADO")} /> Equipo de tercero (fletero)</label>
        </div>
        {contratado ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">{Sel({ k: "transportistaId", label: "Fletero", lista: listas.fleteros, req: true, crear: crearCon("fletero", "fleteros") })}</div>
            {/* FB-345: el chofer y el dominio se eligen de los cargados en el fletero (o se escriben); elegir primero el chofer o el dominio completa el fletero */}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <ElegirDeFletero datos={opciones.datosFleteros} fletero={v.transportistaId} que="choferes" valor={valorElegido(v, "choferes", opciones.datosFleteros, CF)} onElegir={elegir("choferes")} nombreFletero={nombreFletero} />
              <ElegirDeFletero datos={opciones.datosFleteros} fletero={v.transportistaId} que="equipos" valor={valorElegido(v, "equipos", opciones.datosFleteros, CF)} onElegir={elegir("equipos")} nombreFletero={nombreFletero} />
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {Inp({ k: "fleteroDominio", label: "Dominio del camión", ph: "Ej. AB123CD" })}
              {Inp({ k: "fleteroAcoplado", label: "Dominio del acoplado (opcional)", ph: "Ej. AC456EF" })}
              {Inp({ k: "fleteroChofer", label: "Chofer (nombre y apellido)", ph: "Nombre y apellido" })}
              {Inp({ k: "fleteroChoferCuil", label: "CUIL del chofer", ph: "20-12345678-9" })}
            </div>
          </>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {Sel({ k: "unidadId", label: "Equipo (tractor + acoplado)", lista: opciones.unidades })}
              {Sel({ k: "choferId", label: "Chofer", lista: opciones.choferes })}
            </div>
            <p className="mt-2 text-xs text-gray-500">
              Los equipos se arman en Flota → Equipos. Con equipo y chofer el viaje queda “En viaje” (y el tractor y el acoplado también); al cargar las toneladas en destino queda “Finalizado” y vuelven a Disponible.
              {opciones.unidades.length === 0 && <> Todavía no hay equipos: <Link className="text-marca-700 underline" href="/flota?solapa=unidades">crear uno</Link>.</>}
            </p>
          </>
        )}
      </fieldset>

      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-800">Tarifas del viaje</legend>
        {/* FB-130: tarifa llena (el chofer/fletero cobra la del cliente) o un % de ella */}
        <div className="mb-3 flex flex-wrap items-end gap-4 text-sm">
          <span className="font-medium">¿Se paga tarifa llena {contratado ? "al fletero" : "al chofer"}?</span>
          <label className="flex items-center gap-1.5"><input type="radio" name="tarifaLlena" value="SI" checked={v.tarifaLlena === "SI"} onChange={() => tocar("tarifaLlena", "SI")} className="h-4 w-4 accent-marca-600" /> Sí, llena</label>
          <label className="flex items-center gap-1.5"><input type="radio" name="tarifaLlena" value="NO" checked={v.tarifaLlena === "NO"} onChange={() => tocar("tarifaLlena", "NO")} className="h-4 w-4 accent-marca-600" /> No, un %</label>
          {v.tarifaLlena === "NO" && <label className="flex items-center gap-1.5">% que se paga <input name="porcentajeTarifa" inputMode="decimal" value={v.porcentajeTarifa ?? ""} onChange={(e) => tocar("porcentajeTarifa", e.target.value)} className={`input !w-24 ${err.porcentajeTarifa ? "!border-red-400" : ""}`} placeholder="Ej. 90" /></label>}
          {!v.tarifaLlena && <label className="flex items-center gap-1.5 text-gray-500"><input type="radio" name="tarifaLlena" value="" checked onChange={() => tocar("tarifaLlena", "")} className="h-4 w-4" /> Tarifa aparte (viaje anterior)</label>}
        </div>
        {err.porcentajeTarifa && <p className="-mt-2 mb-2 text-xs text-red-600">{err.porcentajeTarifa}</p>}
        <div className="grid gap-4 md:grid-cols-2">
          {Tarifa({ pref: "tarifaCliente", titulo: "Tarifa cliente", modos: MOD_TARIFA, importe: impCliente, ayuda: "Lo que se le factura al cliente." })}
          {v.tarifaLlena === "SI" || v.tarifaLlena === "NO" ? (() => {
            const pct = v.tarifaLlena === "SI" ? 100 : n(v.porcentajeTarifa);
            const val = n(v.tarifaClienteValor);
            const valor = val !== null && pct !== null ? Math.round(val * pct) / 100 : null;
            const imp = valor === null ? null : calc(v.tarifaClienteModalidad || "POR_TONELADA", String(valor), null);
            return (
              <div className="rounded-md border border-gray-200 bg-gray-50 p-3">
                <p className="mb-2 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-800">{contratado ? "Tarifa fletero" : "Tarifa chofer"}</p>
                <p className="text-sm">{valor === null ? "Cargá la tarifa del cliente" + (v.tarifaLlena === "NO" ? " y el %" : "") : <>{pesos(valor)} {(v.tarifaClienteModalidad || "POR_TONELADA") === "POR_VIAJE" ? "por viaje" : "por tonelada"} <span className="text-gray-500">({v.tarifaLlena === "SI" ? "tarifa llena" : `${pct} % de la del cliente`})</span></>}</p>
                <p className="mt-2 text-sm">Importe neto (sin IVA): <b>{imp === null ? "—" : pesos(imp)}</b></p>
                <p className="text-xs text-gray-500">{contratado ? "Lo que se le paga al fletero (costo del viaje)." : "Monto del chofer por el viaje (neto). En su liquidación se le aplica el % de comisión de su ficha."}</p>
              </div>
            );
          })() : contratado
            ? Tarifa({ pref: "tarifaFletero", titulo: "Tarifa fletero", modos: MOD_TARIFA, importe: impFletero, ayuda: "Lo que se le paga al fletero (costo del viaje)." })
            : Tarifa({ pref: "tarifaChofer", titulo: "Tarifa chofer", modos: MOD_CHOFER, importe: impChofer, ayuda: "Monto que le corresponde al chofer por el viaje (neto). En su liquidación se le aplica el % de comisión de su ficha." })}
        </div>
        <p className="mt-3 text-xs text-gray-500">
          {tnAforo !== null && tnAforo > 0 ? "Se afora: las tarifas por tonelada se calculan sobre las toneladas de aforo" : "Las tarifas por tonelada se calculan sobre las toneladas de destino; mientras no estén cargadas, sobre las de origen"}{tnBase !== null ? ` (hoy: ${tnBase.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} t)` : ""}. Quedan guardadas en el viaje.
        </p>
        <div className="mt-4">
          <label className="etiqueta" htmlFor="observaciones">Observaciones</label>
          <textarea id="observaciones" name="observaciones" rows={2} value={v.observaciones ?? ""} onChange={(e) => set("observaciones", e.target.value)} className="input" />
        </div>
      </fieldset>
      {!v.viajeIdaId && (
        <fieldset className={`tarjeta p-4 md:p-5 ${err.tieneRetorno ? "!border-red-400" : ""}`}>
          <legend className="px-1 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-800">Retorno <span className="text-red-500">*</span></legend>
          <p className="mb-2 text-sm">¿El viaje tiene retorno?</p>
          <div className="flex gap-5">
            {[["SI", "Sí, tiene retorno"], ["NO", "No tiene retorno"]].map(([val, txt]) => (
              <label key={val} className="flex items-center gap-2 text-sm">
                <input type="radio" name="tieneRetorno" value={val} checked={v.tieneRetorno === val} className="h-4 w-4 accent-marca-600"
                  onChange={() => { tocar("tieneRetorno", val); if (val === "SI" && !v.retornoOrigenId && v.destinoId) set("retornoOrigenId", v.destinoId); }} />
                {txt}
              </label>
            ))}
          </div>
          {err.tieneRetorno && <p className="mt-1 text-xs text-red-600">{err.tieneRetorno}</p>}
          {v.tieneRetorno === "SI" && (
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {Sel({ k: "retornoOrigenId", label: "Origen del retorno (por defecto, el destino del viaje)", lista: listas.lugares, crear: crearCon("lugar", "lugares") })}
              {Sel({ k: "retornoDestinoId", label: "Destino del retorno", lista: listas.lugares, req: true, crear: crearCon("lugar", "lugares") })}
            </div>
          )}
          {v.tieneRetorno === "SI" && <p className="mt-2 text-xs text-gray-500">Al guardar se crea el viaje de retorno con ese origen y destino, el mismo equipo y chofer, en <b>Pendiente</b>: pasa a <b>En viaje</b> al cargarle las toneladas de origen y se finaliza con las de descarga. Completale el cliente, la carga y las tarifas.</p>}
          {v.tieneRetorno !== "SI" && <input type="hidden" name="retornoOrigenId" value="" />}
        </fieldset>
      )}
      <div className="barra-guardar">
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar viaje"}</button>
        <Link href={cancelarHref} className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}

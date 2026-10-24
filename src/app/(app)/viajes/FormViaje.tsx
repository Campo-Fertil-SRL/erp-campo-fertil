"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import type { OpcionesViaje } from "@/lib/viajes/consultas";
import { crearRapidoAccion, sugerirKmAccion, sugerirTarifasAccion, type EstadoAccion } from "./acciones";
import { Combo, type OpcionCombo } from "@/components/Combo";
import { pesos } from "@/lib/formato";
import { CampoMonto } from "@/components/CampoMonto";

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
  // Clientes, productos y lugares creados en el momento desde este viaje
  const [extras, setExtras] = useState<{ clientes: OpcionCombo[]; productos: OpcionCombo[]; lugares: OpcionCombo[] }>({ clientes: [], productos: [], lugares: [] });
  const listas = { clientes: [...opciones.clientes, ...extras.clientes], productos: [...opciones.productos, ...extras.productos], lugares: [...opciones.lugares, ...extras.lugares] };
  const crearCon = (tipo: "cliente" | "producto" | "lugar", lista: keyof typeof extras) => async (texto: string) => {
    const r = await crearRapidoAccion(tipo, texto);
    if (r.ok) setExtras((e) => ({ ...e, [lista]: e[lista].some((x) => x.valor === r.opcion.valor) ? e[lista] : [...e[lista], r.opcion] }));
    return r;
  };

  useEffect(() => {
    if (estado?.valores) setV(estado.valores);
  }, [estado]);

  const set = (k: string, val: string) =>
    setV((prev) => {
      const nv = { ...prev, [k]: val };
      // Equipo y chofer relacionados: el equipo trae su chofer; el chofer trae su equipo si todavía no hay uno elegido.
      if (k === "unidadId") nv.choferId = opciones.unidades.find((u) => u.valor === val)?.chofer || prev.choferId || "";
      if (k === "choferId" && !prev.unidadId) nv.unidadId = opciones.choferes.find((c) => c.valor === val)?.unidad || "";
      // Campo · lote (FB-052): fija el campo y trae la cosecha activa de ese lote (la más reciente)
      if (k === "loteId") {
        nv.campoId = opciones.lotes.find((l) => l.valor === val)?.campo ?? "";
        if (!opciones.cosechas.some((c) => c.valor === prev.cosechaId && c.lote === val)) nv.cosechaId = opciones.cosechas.find((c) => c.lote === val && c.activa)?.valor ?? "";
      }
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
  const propia = v.mercaderiaPropia === "1";
  const tnO = n(v.toneladas);
  const tnD = n(v.toneladasDestino);
  const tnBase = tnD ?? tnO;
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
  const cosechas = opciones.cosechas.filter((c) => (v.loteId ? c.lote === v.loteId : !v.campoId || c.campo === v.campoId));

  const Sel = ({ k, label, lista, req, crear }: { k: string; label: string; lista: { valor: string; etiqueta: string }[]; req?: boolean; crear?: (t: string) => ReturnType<ReturnType<typeof crearCon>> }) => (
    <Combo id={k} name={k} label={label} opciones={lista} valor={v[k] ?? ""} onChange={(val) => tocar(k, val)} requerido={req} error={err[k]} onCrear={crear} />
  );
  const Inp = ({ k, label, tipo = "text", req, ph, modo }: { k: string; label: string; tipo?: string; req?: boolean; ph?: string; modo?: "decimal" | "numeric" }) => (
    <div>
      <label className="etiqueta" htmlFor={k}>{label} {req && <span className="text-red-500">*</span>}</label>
      <input id={k} name={k} type={tipo} inputMode={modo} placeholder={ph} value={v[k] ?? ""} onChange={(e) => tocar(k, e.target.value)} className={`input ${err[k] ? "!border-red-400" : ""}`} />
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
          {Inp({ k: "cartaPorte", label: "CTG / N° de remito", ph: "N° de carta de porte o remito" })}
          <div>
            {Inp({ k: "kmCargados", label: "Km del viaje", modo: "numeric", ph: "Se proponen los del recorrido" })}
            {sugeridas.kmCargados && v.kmCargados && <p className="mt-1 text-xs text-marca-700">Km guardados de este recorrido: podés cambiarlos.</p>}
          </div>
          {Inp({ k: "toneladas", label: "Toneladas en origen", modo: "decimal", ph: "Ej. 30,50 (hasta 4 decimales)" })}
          {Inp({ k: "toneladasDestino", label: "Toneladas en destino", modo: "decimal", ph: "Al descargar" })}
          <div>
            <p className="etiqueta">Diferencia destino − origen</p>
            <p className={`rounded-md bg-gray-50 px-3 py-2 text-sm ${dif !== null && dif < 0 ? "text-red-700" : ""}`}>
              {dif === null ? "—" : `${dif.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} t`}
            </p>
          </div>
        </div>
        <div className="mt-4 rounded-md bg-marca-50 p-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" name="mercaderiaPropia" value="1" checked={propia} onChange={(e) => tocar("mercaderiaPropia", e.target.checked ? "1" : "")} className="h-4 w-4 accent-marca-600" />
            Mercadería propia
          </label>
          {propia && (
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {Sel({ k: "loteId", label: "Campo · lote de donde sale", lista: opciones.lotes, req: true })}
              <input type="hidden" name="campoId" value={v.campoId ?? ""} />
              {Sel({ k: "cosechaId", label: "Cosecha (se trae la activa del lote)", lista: cosechas })}
              {v.loteId && !cosechas.some((c) => c.activa) && <p className="text-xs text-gray-500 sm:col-span-2">Ese lote no tiene una cosecha activa (de una siembra abierta){cosechas.length ? ": podés elegir una de campañas cerradas" : ""}; se puede guardar igual y vincularla después.</p>}
              {Inp({ k: "mermaPorcentaje", label: "Merma % (humedad + basura)", modo: "decimal", ph: "Ej. 3,5" })}
              {Inp({ k: "toneladasNetas", label: "Toneladas netas (después de secado y limpieza)", modo: "decimal", ph: "O cargá directamente lo neto" })}
              <p className="text-xs text-gray-600 sm:col-span-2">{(() => {
                const merma = n(v.mermaPorcentaje), netas = n(v.toneladasNetas);
                const f = (x: number) => x.toLocaleString("es-AR", { maximumFractionDigits: 2 });
                if (netas !== null && tnBase) return `Merma calculada: ${f((1 - netas / tnBase) * 100)} % sobre ${f(tnBase)} t descargadas.`;
                if (merma !== null && tnBase) return `Quedan ${f((tnBase * (100 - merma)) / 100)} t netas de ${f(tnBase)} t descargadas.`;
                return "Cargá el % de merma o las toneladas netas (el otro se calcula). Si cargás las dos, valen las toneladas netas. Es la base del ingreso del lote.";
              })()}</p>
            </div>
          )}
        </div>
      </fieldset>

      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-800">Transporte</legend>
        <div className="mb-3 flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-1"><input type="radio" name="tipoTransporte" value="PROPIO" checked={!contratado} onChange={() => tocar("tipoTransporte", "PROPIO")} /> Equipo propio</label>
          <label className="flex items-center gap-1"><input type="radio" name="tipoTransporte" value="CONTRATADO" checked={contratado} onChange={() => tocar("tipoTransporte", "CONTRATADO")} /> Equipo de tercero (fletero)</label>
        </div>
        {contratado ? (
          <div className="grid gap-4 sm:grid-cols-2">{Sel({ k: "transportistaId", label: "Fletero", lista: opciones.transportistas, req: true })}</div>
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
        <div className="grid gap-4 md:grid-cols-2">
          {Tarifa({ pref: "tarifaCliente", titulo: "Tarifa cliente", modos: MOD_TARIFA, importe: impCliente, ayuda: "Lo que se le factura al cliente." })}
          {contratado
            ? Tarifa({ pref: "tarifaFletero", titulo: "Tarifa fletero", modos: MOD_TARIFA, importe: impFletero, ayuda: "Lo que se le paga al fletero (costo del viaje)." })
            : Tarifa({ pref: "tarifaChofer", titulo: "Tarifa chofer", modos: MOD_CHOFER, importe: impChofer, ayuda: "Monto que le corresponde al chofer por el viaje (neto). En su liquidación se le aplica el % de comisión de su ficha." })}
        </div>
        <p className="mt-3 text-xs text-gray-500">
          Las tarifas por tonelada se calculan sobre las toneladas de destino; mientras no estén cargadas, sobre las de origen{tnBase !== null ? ` (hoy: ${tnBase.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} t)` : ""}. Quedan guardadas en el viaje.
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

"use client";
import Link from "next/link";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { Combo } from "@/components/Combo";
import { calcularIngreso, mermaPropuesta, OPERACIONES, puntosHumedad } from "@/lib/planta/calculos";
import type { OpcionesIngreso } from "@/lib/planta/consultas";
import type { EstadoIngreso } from "./acciones";
import { TraerArca } from "@/components/planta/TraerArca";

const n = (v?: string) => { const s = (v ?? "").trim().replace(/\s/g, ""); if (!s) return null; const t = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s; const x = Number(t); return Number.isFinite(x) ? x : null; };
const kg = (x: number) => x.toLocaleString("es-AR");
const usd = (x: { toNumber(): number }) => `U$D ${x.toNumber().toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const $ = (x: { toNumber(): number }) => x.toNumber().toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });

/** Ingreso de cereal a planta (FB-160): lo declarado, lo medido por la planta y los servicios, con los cálculos en vivo. */
export function FormIngreso({ opciones: o, valores: inicial, accion, cancelar }: { opciones: OpcionesIngreso; valores: Record<string, string>; accion: (p: EstadoIngreso, f: FormData) => Promise<EstadoIngreso>; cancelar: string }) {
  const [estado, enviar, pend] = useActionState(accion, undefined);
  const [v, setV] = useState<Record<string, string>>(inicial);
  const err = estado?.errores ?? {};
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  // FB-168/177: dólar propuesto según la fecha del ingreso, tomado de las cotizaciones del sistema (editable).
  // Se propone solo mientras no se lo cambie a mano; cambiándolo, queda el que se escribió.
  // FB-177: BNA divisa venta del último día ANTES de la fecha del ingreso (en general, el del día anterior)
  const dolarDe = (fecha?: string) => (fecha ? [...o.dolares].reverse().find((d) => d.fecha < fecha) : undefined);
  const auto = useRef(!inicial.tipoCambio);
  const ultimoAuto = useRef("");
  useEffect(() => {
    if (!auto.current) return;
    const d = dolarDe(v.fecha);
    const valor = d ? d.valor.replace(".", ",") : "";
    ultimoAuto.current = valor;
    setV((p) => (p.tipoCambio === valor ? p : { ...p, tipoCambio: valor }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.fecha]);
  useEffect(() => { if (v.tipoCambio !== ultimoAuto.current) auto.current = false; }, [v.tipoCambio]);
  const dolarSugerido = dolarDe(v.fecha);
  // FB-208: la merma se propone con las reglas del cereal (tabla de humedad, volátil, manipuleo y zaranda) mientras no se la escriba a mano
  const reglas = o.cereales.find((c) => c.valor === v.productoId)?.reglas ?? null;
  // FB-503: «Se dejó en» vacío = la humedad base del cereal (o la de entrada, si entró más seca que la base)
  const hum = n(v.humedad);
  const hfEscrita = (v.humedadFinal ?? "").trim() !== "";
  const hf = hfEscrita ? n(v.humedadFinal) : reglas?.base != null && hum !== null ? Math.min(reglas.base, hum) : null;
  const propuesta = mermaPropuesta(n(v.kgSinMerma) ?? 0, hum, hf, puntosHumedad(hum, hf), reglas);
  const pc = (x: number) => x.toLocaleString("es-AR", { maximumFractionDigits: 3 });
  const detalleMerma = [
    propuesta.detalle.humedad ? `humedad ${pc(propuesta.detalle.humedad)} %${propuesta.detalle.porTabla ? ` (tabla en ${pc(propuesta.detalle.buscada ?? 0)} %)` : " (sin tabla: por puntos)"}` : "",
    propuesta.detalle.volatil ? `volátil ${pc(propuesta.detalle.volatil)} %` : "", propuesta.detalle.manipuleo ? `manipuleo ${pc(propuesta.detalle.manipuleo)} %` : "",
    propuesta.detalle.zaranda ? `zaranda ${pc(propuesta.detalle.zaranda)} %` : "",
  ].filter(Boolean).join(" + ");
  const [conMerma, setConMerma] = useState<string | null>(null); // FB-202: texto mientras se escribe los kg con merma
  // FB-215/216: poner la merma propuesta y volver a recalcularla sola al cambiar kilos o humedades
  const recalcular = () => { const valor = propuesta.kg ? String(propuesta.kg) : ""; mermaAuto.current = true; ultimaMerma.current = valor; setConMerma(null); set("mermaKg", valor); };
  const mermaAuto = useRef(!inicial.mermaKg || inicial.mermaKg === "0"); // FB-193: en 0 también se propone
  const ultimaMerma = useRef(inicial.mermaKg ?? "");
  useEffect(() => {
    if (!mermaAuto.current) return;
    const m = propuesta.kg;
    const valor = m ? String(m) : "";
    ultimaMerma.current = valor;
    setV((p) => (p.mermaKg === valor ? p : { ...p, mermaKg: valor }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.kgSinMerma, v.humedad, v.humedadFinal, v.productoId]);
  useEffect(() => { const m = v.mermaKg ?? ""; if (m !== ultimaMerma.current && m !== (inicial.mermaKg ?? "")) mermaAuto.current = false; }, [v.mermaKg]); // eslint-disable-line react-hooks/exhaustive-deps
  // FB-163: se propone el precio general; el de cada cliente se ajusta al facturar (Servicios a productores)
  // FB-173: precio vigente a la fecha del ingreso; para Campo Fértil el suyo (si lo tiene), para un tercero el general
  const esInterno = (id?: string) => !!o.productores.find((x) => x.valor === id)?.interno;
  const precioDe = (servicio: string, productorId = v.productorId, fecha = v.fecha) => {
    const vig = o.precios.filter((p) => p.servicio === servicio && (!fecha || p.desde <= fecha)).sort((a, b) => b.desde.localeCompare(a.desde));
    return ((esInterno(productorId) ? vig.find((p) => p.clienteId === productorId) : undefined) ?? vig.find((p) => !p.clienteId))?.precio ?? "";
  };
  // FB-164: Campo Fértil (cliente interno) → siempre propio y con su campo; un tercero → acopio, compra o canje, sin campo
  const elegirProductor = (id: string) => setV((p) => {
    const interno = esInterno(id);
    return { ...p, productorId: id, precioParitaria: precioDe("PARITARIA", id, p.fecha) || p.precioParitaria, precioSecado: precioDe("SECADO", id, p.fecha) || p.precioSecado,
      operacion: !id ? "" : interno ? "PROPIO" : p.operacion && p.operacion !== "PROPIO" ? p.operacion : "ACOPIO",
      ...(interno ? {} : { campoId: "", loteId: "", campaniaId: "" }), campoTexto: "" };
  });
  // FB-164: el viaje tiene que ser del mismo cereal; si se cambia el cereal, se suelta el viaje de otro
  const elegirCereal = (id: string) => setV((p) => ({ ...p, productoId: id, viajeId: p.viajeId && o.viajes.find((x) => x.valor === p.viajeId)?.productoId !== id ? "" : p.viajeId, siloId: p.siloId || (o.silos.find((s) => s.productoId === id)?.valor ?? "") }));
  const elegirViaje = (id: string) => {
    const x = o.viajes.find((y) => y.valor === id);
    // FB-227: al cambiar de viaje, lo que había traído el viaje anterior se reemplaza por lo del nuevo (lo escrito a mano
    // no se toca); sin viaje, se borra lo que venía del anterior
    setV((p) => {
      const ant = o.viajes.find((y) => y.valor === p.viajeId);
      const toma = (actual: string | undefined, delAnterior: string | undefined, delNuevo: string | undefined) =>
        !actual || (ant && actual === (delAnterior ?? "")) ? (delNuevo ?? "") : actual;
      return { ...p, viajeId: id,
        fecha: toma(p.fecha, ant?.fecha, x?.fecha) || p.fecha, productoId: toma(p.productoId, ant?.productoId, x?.productoId) || p.productoId,
        ctg: toma(p.ctg, ant?.cartaPorte, x?.cartaPorte), kgSinMerma: toma(p.kgSinMerma, ant?.kg, x?.kg), localidad: toma(p.localidad, ant?.localidad, x?.localidad) };
    });
  };
  const c = useMemo(() => calcularIngreso({ kgSinMerma: n(v.kgSinMerma) ?? 0, mermaKg: n(v.mermaKg) ?? 0, humedad: hum, humedadFinal: hf, precioParitaria: n(v.precioParitaria), precioSecado: n(v.precioSecado), precioFumigacion: n(v.precioFumigacion), precioInhibidor: n(v.precioInhibidor), tipoCambio: n(v.tipoCambio), alicuotaIva: o.iva }), [v, o.iva, hum, hf]);
  const viaje = o.viajes.find((x) => x.valor === v.viajeId);
  const difDeclarado = n(v.kgDeclarado) !== null && n(v.kgSinMerma) !== null ? n(v.kgSinMerma)! - n(v.kgDeclarado)! : null;

  const Campo = ({ k, label, tipo = "text", ph, modo, ancho }: { k: string; label: string; tipo?: string; ph?: string; modo?: "decimal" | "numeric"; ancho?: string }) => (
    <label className={`block ${ancho ?? ""}`}><span className="etiqueta">{label}</span>
      <input name={k} type={tipo} inputMode={modo} placeholder={ph} value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} className={`input ${err[k] ? "!border-red-400" : ""}`} />
      {err[k] && <span className="mt-1 block text-xs text-red-700">{err[k]}</span>}
    </label>
  );
  const Sel = ({ k, label, lista, vacio = "—", onCambio }: { k: string; label: string; lista: { valor: string; etiqueta: string }[]; vacio?: string; onCambio?: (x: string) => void }) => (
    <label className="block"><span className="etiqueta">{label}</span>
      <select name={k} value={v[k] ?? ""} onChange={(e) => (onCambio ? onCambio(e.target.value) : set(k, e.target.value))} className={`input ${err[k] ? "!border-red-400" : ""}`}>
        <option value="">{vacio}</option>{lista.map((x) => <option key={x.valor} value={x.valor}>{x.etiqueta}</option>)}
      </select>{err[k] && <span className="mt-1 block text-xs text-red-700">{err[k]}</span>}
    </label>
  );
  const Dato = ({ t, children }: { t: string; children: React.ReactNode }) => <div><p className="etiqueta">{t}</p><p className="rounded-md bg-gray-50 px-3 py-2 text-sm font-medium">{children}</p></div>;

  return (
    <form action={enviar} className="space-y-4">
      {estado?.mensaje && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</div>}
      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="px-1 text-sm font-semibold">Ingreso</legend>
        {Campo({ k: "fecha", label: "Fecha *", tipo: "date" })}
        {Sel({ k: "productoId", label: "Cereal *", lista: o.cereales, vacio: "Seleccionar…", onCambio: elegirCereal })}
        <div className="lg:col-span-2"><Combo id="productorId" name="productorId" label="Productor" opciones={o.productores} valor={v.productorId ?? ""} onChange={elegirProductor} requerido error={err.productorId} /></div>
        {!v.productorId ? <Dato t="De quién es el cereal *">Elegí primero el productor</Dato>
          : esInterno(v.productorId) ? (<>
            <input type="hidden" name="operacion" value="PROPIO" />
            {Sel({ k: "campoId", label: "Campo *", lista: o.campos, vacio: "Seleccionar…", onCambio: (x) => setV((p) => ({ ...p, campoId: x, loteId: "" })) })}
            {Sel({ k: "loteId", label: "Lote", lista: o.lotes.filter((l) => !v.campoId || l.campoId === v.campoId) })}
            {Sel({ k: "campaniaId", label: "Campaña", lista: o.campanias })}
          </>)
          : Sel({ k: "operacion", label: "De quién es el cereal *", lista: OPERACIONES.filter(([k]) => k !== "PROPIO").map(([valor, etiqueta]) => ({ valor, etiqueta })), vacio: "Seleccionar…" })}
        <label className="flex items-center gap-2 self-end pb-2 text-sm lg:col-span-4"><input type="checkbox" name="directo" value="1" checked={v.directo === "1"} onChange={(e) => set("directo", e.target.checked ? "1" : "")} className="h-4 w-4 accent-marca-600" /> <b>Directo</b>: no entra a planta, va directo al cliente (no suma stock)</label>
      </fieldset>

      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="px-1 text-sm font-semibold">Flete y documentación</legend>
        <div className="sm:col-span-2 lg:col-span-4">
          <Combo id="viajeId" name="viajeId" label="Viaje (si el flete es nuestro o de un fletero cargado en Transporte)" opciones={o.viajes.filter((x) => x.valor === v.viajeId || ((!v.productoId || x.productoId === v.productoId) && (!v.fecha || x.fecha === v.fecha)))} valor={v.viajeId ?? ""} onChange={elegirViaje} error={err.viajeId} placeholder={v.productoId ? "Escribí el N° de viaje, chofer o CTG… (viajes marcados «Ingreso en planta» de este cereal y de la fecha del ingreso; vacío si el flete lo pone el productor)" : "Elegí primero el cereal para ver sus viajes"} />
          {/* FB-190: solo los viajes del día del ingreso */}
          {v.productoId && v.fecha && !v.viajeId && !o.viajes.some((x) => x.productoId === v.productoId && x.fecha === v.fecha) && <p className="mt-1 text-xs text-gray-600">No hay viajes de este cereal marcados «Ingreso en planta» del {v.fecha.split("-").reverse().join("/")}.</p>}
          {viaje && <p className="mt-1 text-xs text-marca-700">Transporte: {viaje.transporte}{viaje.chofer ? ` · Chofer: ${viaje.chofer}` : ""}{viaje.patente ? ` · ${viaje.patente}` : ""}. La tarifa, los km y la facturación del flete están en el viaje.</p>}
        </div>
        {!v.viajeId && <>{Campo({ k: "transporte", label: "Transporte (a cargo del productor)" })}{Campo({ k: "chofer", label: "Chofer" })}{Campo({ k: "patente", label: "Patente" })}</>}
        {Campo({ k: "localidad", label: "Localidad" })}
        {Campo({ k: "romaneo", label: "N° de romaneo" })}
        {Campo({ k: "cartaPorte", label: "Carta de porte" })}
        {Campo({ k: "ctg", label: "CTG" })}
        {Campo({ k: "fechaCartaPorte", label: "Fecha de la carta de porte", tipo: "date" })}
        {/* FB-285: con el CTG, trae de ARCA lo de la carta de porte (sobre todo para los directos del campo al comprador) */}
        <TraerArca ctg={v.ctg ?? ""} uso="ingreso" valores={v}
          aplicar={({ productoId, productorId, ...resto }) => { setV((p) => ({ ...p, ...resto })); if (productorId) elegirProductor(productorId); if (productoId) elegirCereal(productoId); }}
          nombre={(k, x) => (k === "productoId" ? o.cereales.find((c) => c.valor === x)?.etiqueta : k === "productorId" ? o.productores.find((c) => c.valor === x)?.etiqueta : undefined) ?? x} />
      </fieldset>

      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-3">
        <legend className="px-1 text-sm font-semibold">Declarado por el productor</legend>
        {Campo({ k: "kgDeclarado", label: "Kg declarados", modo: "numeric" })}
        {Campo({ k: "kgConMermaDeclarado", label: "Kg con merma declarados", modo: "numeric" })}
        {Campo({ k: "mermaDeclarada", label: "Mermas declaradas (kg)", modo: "numeric" })}
      </fieldset>

      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="px-1 text-sm font-semibold">Medido por la planta</legend>
        {/* FB-216: recalcular con lo cargado (merma según el cereal, kg con merma, puntos y servicios); después sigue sola */}
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
          <button type="button" className="btn-secundario !py-1.5 text-sm" onClick={recalcular}>↻ Recalcular</button>
          <span className="text-xs text-gray-600">Vuelve a calcular la merma y los kg con merma con los kilos y las humedades cargados; si cambiás algo, se sigue recalculando sola.</span>
        </div>
        {Campo({ k: "kgSinMerma", label: "Kg sin merma *", modo: "numeric" })}
        <div>{Campo({ k: "mermaKg", label: "Merma (kg) · se propone según el cereal", modo: "numeric" })}
          {/* FB-208: de dónde sale la merma propuesta */}
          <span className="mt-1 block text-xs text-gray-600">{detalleMerma ? `Propuesta: ${detalleMerma} = ${pc(propuesta.detalle.total)} % → ${kg(propuesta.kg)} kg` : "Sin merma para esa humedad"}{propuesta.kg !== (n(v.mermaKg) ?? 0) && v.mermaKg ? " (escrita a mano)" : ""}</span>
          {/* FB-215: volver a la propuesta; desde ahí se recalcula sola al cambiar kilos o humedades */}
          {propuesta.kg !== (n(v.mermaKg) ?? 0) && (
            <button type="button" className="mt-1 text-xs font-medium text-marca-700 underline hover:text-marca-900" onClick={recalcular}>
              Usar la propuesta ({kg(propuesta.kg)} kg)
            </button>
          )}</div>
        {/* FB-202: los kg con merma se pueden escribir; la merma pasa a ser la diferencia y los puntos de humedad no cambian */}
        <label className="block"><span className="etiqueta">Kg con merma (a liquidar) · se puede escribir</span>
          <input inputMode="numeric" value={conMerma ?? kg(c.kgConMerma)} onFocus={() => setConMerma(String(c.kgConMerma))} onBlur={() => setConMerma(null)}
            onChange={(e) => { const t = e.target.value; setConMerma(t); const con = n(t); const sin = n(v.kgSinMerma); if (con !== null && sin !== null) set("mermaKg", String(Math.round(sin - con))); }}
            className={`input ${c.kgConMerma > (n(v.kgSinMerma) ?? 0) ? "!border-red-400" : ""}`} />
          {difDeclarado !== null && difDeclarado !== 0 && <span className={`mt-1 block text-xs ${difDeclarado < 0 ? "text-red-700" : "text-gray-600"}`}>({difDeclarado > 0 ? "+" : ""}{kg(difDeclarado)} kg sin merma vs. declarado)</span>}
        </label>
        {Sel({ k: "siloId", label: "Silo", lista: o.silos, vacio: v.directo === "1" ? "No entra (directo)" : "—" })}
        {Campo({ k: "humedad", label: "Humedad %", modo: "decimal" })}
        <label className="block"><span className="etiqueta">Se dejó en (humedad %)</span>
          <input type="text" inputMode="decimal" placeholder={reglas?.base != null ? `${reglas.base.toLocaleString("es-AR")} (humedad base)` : "Ej. la base del cereal"} value={v.humedadFinal ?? ""} onChange={(e) => set("humedadFinal", e.target.value)} className={`input ${err.humedadFinal ? "!border-red-400" : ""}`} />
          {/* FB-503: vacío se guarda la humedad base del cereal */}
          <input type="hidden" name="humedadFinal" value={hfEscrita ? v.humedadFinal : hf === null ? "" : String(hf).replace(".", ",")} />
          {err.humedadFinal ? <span className="mt-1 block text-xs text-red-700">{err.humedadFinal}</span>
            : !hfEscrita && hf !== null && <span className="mt-1 block text-xs text-gray-600">Vacío: se toma la humedad base ({hf.toLocaleString("es-AR")} %)</span>}
        </label>
        <Dato t="Puntos de humedad">{c.puntos ? c.puntos.toNumber().toLocaleString("es-AR") : "—"}</Dato>
        {Campo({ k: "ph", label: "PH", modo: "decimal" })}
        {Campo({ k: "factor", label: "Factor de calidad (si corresponde)", modo: "decimal" })}
        <div className="sm:col-span-2 lg:col-span-3">{Campo({ k: "observaciones", label: "Observaciones" })}</div>
      </fieldset>

      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="px-1 text-sm font-semibold">Servicios al productor (U$D por tonelada; secado por tonelada y punto)</legend>
        {Campo({ k: "precioParitaria", label: "Paritaria (carga y descarga)", modo: "decimal" })}
        {Campo({ k: "precioSecado", label: "Secado (por punto)", modo: "decimal" })}
        {Campo({ k: "precioFumigacion", label: "Fumigación", modo: "decimal", ph: `Vacío = no se fumigó${precioDe("FUMIGACION") ? ` · general ${precioDe("FUMIGACION")}` : ""}` })}
        {Campo({ k: "precioInhibidor", label: "Inhibidor de olor", modo: "decimal", ph: `Vacío = no se aplicó${precioDe("INHIBIDOR") ? ` · general ${precioDe("INHIBIDOR")}` : ""}` })}
        <div>
          {Campo({ k: "tipoCambio", label: "Dólar BNA divisa venta (día anterior)", modo: "decimal" })}
          {!dolarSugerido && v.fecha && <p className="mt-1 text-xs text-amber-700">Todavía no está el dólar divisa BNA anterior a esta fecha (se trae solo de internet; revisá Cotizaciones). Mientras tanto se puede escribir acá.</p>}
          {dolarSugerido && <p className="mt-1 text-xs text-gray-600">BNA divisa venta del {dolarSugerido.fecha.split("-").reverse().join("/")}: {dolarSugerido.valor.replace(".", ",")}{n(v.tipoCambio) !== Number(dolarSugerido.valor) && <> · <button type="button" className="text-marca-700 underline" onClick={() => { auto.current = true; ultimoAuto.current = dolarSugerido.valor.replace(".", ","); set("tipoCambio", ultimoAuto.current); }}>usar este</button></>}</p>}
        </div>
        <Dato t="Paritaria">{usd(c.usdParitaria)}</Dato>
        <Dato t="Secado">{usd(c.usdSecado)}</Dato>
        <Dato t="Fumigación">{usd(c.usdFumigacion)}</Dato>
        <Dato t="Inhibidor de olor">{usd(c.usdInhibidor)}</Dato>
        <Dato t="Total servicios">{usd(c.totalUsd)}</Dato>
        <Dato t="Neto en pesos">{$(c.neto)}</Dato>
        <Dato t={`IVA ${o.iva} %`}>{$(c.iva)}</Dato>
        <Dato t="Final">{$(c.total)}</Dato>
        <Dato t="Facturación">{esInterno(v.productorId) ? "Cereal propio: no se factura, va como gasto del campo" : "Se factura en Servicios a productores"}</Dato>
        <div className="sm:col-span-2 lg:col-span-3">{Campo({ k: "obsServicios", label: "Observaciones de los servicios" })}</div>
      </fieldset>

      <div className="tarjeta sticky bottom-0 flex gap-2 p-3">
        <button className="btn-primario" disabled={pend}>{pend ? "Guardando…" : "Guardar ingreso"}</button>
        <Link href={cancelar} className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}

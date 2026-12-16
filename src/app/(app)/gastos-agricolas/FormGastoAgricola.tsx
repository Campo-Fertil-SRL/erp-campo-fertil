"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { guardarGasto, siembrasDeCampania, vistaPrevia } from "./acciones";
import { METODOS_PRORRATEO } from "@/lib/agro/calculos";
import { pesos, num } from "@/lib/formato";
import { CampoMonto } from "@/components/CampoMonto";

type Op = { valor: string; etiqueta: string };
type Datos = Awaited<ReturnType<typeof siembrasDeCampania>>;
type Siembra = Datos["siembras"][number];

export function FormGastoAgricola({ campanias, campos, categorias, proveedores, campaniaInicial, razones = [], divisas = [] }: { campanias: Op[]; campos: Op[]; categorias: Op[]; proveedores: Op[]; campaniaInicial: string; razones?: Op[]; divisas?: { fecha: string; valor: string }[] }) {
  const [estado, enviar, pendiente] = useActionState(guardarGasto, undefined);
  const [campania, setCampania] = useState(campaniaInicial);
  const [campo, setCampo] = useState("");
  const [metodo, setMetodo] = useState("HECTAREAS");
  const [siembras, setSiembras] = useState<Siembra[]>([]);
  // FB-275: cultivos del ciclo (se tildan entre cuáles se reparte) y razón social sugerida según los campos
  const [cultivos, setCultivos] = useState<Datos["cultivos"]>([]);
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [rs, setRs] = useState(razones[0]?.valor ?? "");
  const [rsManual, setRsManual] = useState(false);
  const [prev, setPrev] = useState<Awaited<ReturnType<typeof vistaPrevia>> | null>(null);
  const [, iniciar] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  // FB-274: moneda y cotización (dólar divisa venta del día del gasto, o el último anterior; se puede cambiar)
  const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10));
  const [moneda, setMoneda] = useState("ARS");
  const [cot, setCot] = useState<string | null>(null);
  // FB-437: fecha de pago: hasta ese día el dólar se actualiza solo (el último cargado hasta hoy, o el del día de pago)
  const [pago, setPago] = useState("");
  const hoyIso = new Date().toISOString().slice(0, 10);
  const divisaAl = (f: string) => { let r: { fecha: string; valor: string } | null = null; for (const x of divisas) { if (x.fecha <= f) r = x; else break; } return r; };
  const divisa = divisaAl(pago ? (pago < hoyIso ? pago : hoyIso) : fecha);

  useEffect(() => {
    iniciar(async () => {
      const d = await siembrasDeCampania(campania, elegidos, campo);
      setSiembras(d.siembras); setCultivos(d.cultivos);
      if (!rsManual && d.razonSocialId) setRs(String(d.razonSocialId));
      setTimeout(actualizarPrevia, 0);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campania, campo, elegidos.join(",")]);
  const actualizarPrevia = () => { if (form.current) { const fd = new FormData(form.current); iniciar(async () => setPrev(await vistaPrevia(fd))); } };

  return (
    <form ref={form} action={enviar} onChange={() => setTimeout(actualizarPrevia, 0)} className="space-y-5">
      {estado?.error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.error}</div>}
      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <div><label className="etiqueta">Fecha *</label><input type="date" name="fecha" value={fecha} onChange={(e) => setFecha(e.target.value)} className="input" /></div>
        <div><label className="etiqueta">Campaña *</label><select name="ciclo" value={campania} onChange={(e) => { setCampania(e.target.value); setElegidos([]); }} className="input">{campanias.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></div>
        <div className="sm:col-span-2">
          <span className="etiqueta">Cultivos entre los que se reparte</span>
          <div className="flex flex-wrap gap-3 py-1">
            {cultivos.length === 0 ? <span className="text-sm text-gray-500">No hay cultivos sembrados en esta campaña.</span> : cultivos.map((c) => (
              <label key={c.id} className="flex items-center gap-1 text-sm"><input type="checkbox" name="cultivoId" value={c.id} checked={elegidos.includes(String(c.id))} onChange={(e) => setElegidos(e.target.checked ? [...elegidos, String(c.id)] : elegidos.filter((x) => x !== String(c.id)))} /> {c.nombre}</label>
            ))}
          </div>
          <p className="text-xs text-gray-500">{elegidos.length ? "Se reparte solo entre los cultivos tildados." : "Sin tildar ninguno: se reparte entre todos los cultivos de la campaña."}</p>
        </div>
        <div><label className="etiqueta">Categoría *</label><select name="categoriaId" className="input"><option value="">Seleccionar…</option>{categorias.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></div>
        <div className="sm:col-span-2"><label className="etiqueta">Descripción *</label><input name="descripcion" className="input" placeholder="Ej. Alquiler campo El Ombú 2026/2027" /></div>
        <div>
          <label className="etiqueta">Importe *</label>
          <div className="flex gap-2"><CampoMonto name="importe" className="input" /><select name="moneda" value={moneda} onChange={(e) => setMoneda(e.target.value)} className="input w-24"><option value="ARS">$</option><option value="USD">US$</option></select></div>
        </div>
        {moneda === "USD" && (
          <div>
            <label className="etiqueta">Se paga el (opcional)</label>
            <input type="date" name="cotizacionHasta" value={pago} min={fecha || undefined} onChange={(e) => setPago(e.target.value)} className="input" />
            <p className="mt-1 text-xs text-gray-500">Si se paga más adelante, el dólar se actualiza solo todos los días hasta esa fecha, y ese día queda fijo.</p>
          </div>
        )}
        {moneda === "USD" && (
          <div>
            <label className="etiqueta">Cotización (dólar divisa venta){pago && " · provisoria"}</label>
            {pago
              ? <input value={divisa?.valor ?? ""} readOnly className="input bg-gray-50" aria-label="Cotización provisoria" />
              : <input name="cotizacion" inputMode="decimal" value={cot ?? divisa?.valor ?? ""} onChange={(e) => setCot(e.target.value)} className="input" />}
            <p className="mt-1 text-xs text-gray-500">{!fecha ? "Elegí una fecha válida." : pago
              ? (divisa ? `La del ${divisa.fecha.split("-").reverse().join("/")} (la última hasta hoy). Se actualiza sola hasta el ${pago.split("-").reverse().join("/")}.` : "Todavía no hay dólar divisa cargado.")
              : divisa ? `La del ${divisa.fecha.split("-").reverse().join("/")} (día del gasto o el anterior). Se puede cambiar. El reparto se hace en pesos.` : "No hay dólar divisa cargado a esa fecha: cargala a mano."}</p>
          </div>
        )}
        <div><label className="etiqueta">Proveedor</label><select name="proveedorId" className="input"><option value="">—</option>{proveedores.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></div>
        {razones.length > 0 && <div><label className="etiqueta">Imputa a (razón social)</label><select name="razonSocialId" className="input" value={rs} onChange={(e) => { setRs(e.target.value); setRsManual(true); }}>{razones.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select><p className="mt-1 text-xs text-gray-500">{rsManual ? "Elegida a mano." : "Según a nombre de quién están los campos. Se puede cambiar."}</p></div>}
        <div><label className="etiqueta">Clase</label><select name="clase" className="input" defaultValue="INDIRECTO"><option value="DIRECTO">Directo</option><option value="INDIRECTO">Indirecto</option><option value="GENERAL">General</option></select></div>
      </fieldset>
      <fieldset className="tarjeta p-4">
        <legend className="px-1 text-sm font-semibold text-gray-700">Distribución</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <div><label className="etiqueta">Método</label><select name="metodo" value={metodo} onChange={(e) => setMetodo(e.target.value)} className="input">{METODOS_PRORRATEO.map((m) => <option key={m.valor} value={m.valor}>{m.etiqueta}</option>)}</select></div>
          <div><label className="etiqueta">Limitar a un campo</label><select name="campoId" value={campo} onChange={(e) => setCampo(e.target.value)} className="input"><option value="">Todos los campos</option>{campos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></div>
          {metodo === "DIRECTO" && (
            <div><label className="etiqueta">Siembra</label><select name="siembraId" className="input"><option value="">Seleccionar…</option>{siembras.map((s) => <option key={s.siembraId} value={s.siembraId}>{s.nombre}</option>)}</select></div>
          )}
        </div>
        {(metodo === "PORCENTAJE" || metodo === "MANUAL") && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {siembras.map((s) => (
              <label key={s.siembraId} className="flex items-center gap-2 text-sm">
                <input name={`valor_${s.siembraId}`} inputMode="decimal" className="input w-28" placeholder={metodo === "PORCENTAJE" ? "%" : "$"} />
                <span>{s.nombre} <span className="text-xs text-gray-500">({num(s.hectareas)} ha)</span></span>
              </label>
            ))}
          </div>
        )}
        {siembras.length === 0 && <p className="mt-2 text-sm text-orange-700">No hay siembras cargadas en esta campaña{campo ? " para ese campo" : ""}: cargalas primero en Siembras.</p>}
        <div className="mt-4 rounded-md bg-gray-50 p-3 text-sm">
          <p className="mb-1 font-medium">Vista previa del reparto</p>
          {!prev ? <p className="text-gray-500">Completá importe y método.</p> : "error" in prev && prev.error ? <p className="text-orange-700">{prev.error}</p> : (
            <table className="w-full"><tbody>{prev.reparto?.map((r) => <tr key={r.nombre}><td>{r.nombre}</td><td className="text-right">{r.porcentaje} %</td><td className="text-right">{pesos(r.importe)}</td></tr>)}</tbody></table>
          )}
        </div>
      </fieldset>
      <div className="barra-guardar">
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar gasto"}</button>
        <Link href="/gastos-agricolas" className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}

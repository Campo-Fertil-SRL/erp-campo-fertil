"use client";
// FB-309: formulario de la orden de carga.
import { useActionState, useState } from "react";
import Link from "next/link";
import { crearOrdenAccion, type EstadoOrden } from "./acciones";
import { TIPOS_EQUIPO_ORDEN } from "@/lib/viajes/ordenCargaTipos";

type Op = { valor: string; etiqueta: string };
export interface OpcionesOrden { campos: (Op & { cereales: string[] })[]; productos: Op[]; lugares: Op[]; unidades: (Op & { chofer: string })[]; choferes: (Op & { unidad: string })[]; transportistas: Op[]; datosFleteros: Record<string, { choferes: { nombre: string; cuil: string }[]; equipos: { dominio: string; acoplado: string }[] }> }

/** Etiqueta + control + error (fuera del componente: si no, el campo se rearma en cada tecla y pierde el foco). */
function Campo({ label, children, req, error }: { label: string; children: React.ReactNode; req?: boolean; error?: string }) {
  return <label className="block"><span className="etiqueta">{label}{req && <span className="text-red-500"> *</span>}</span>{children}{error && <span className="mt-1 block text-xs text-red-600">{error}</span>}</label>;
}

export function FormOrden({ op, inicial }: { op: OpcionesOrden; inicial: Record<string, string> }) {
  const [estado, enviar, pend] = useActionState<EstadoOrden, FormData>(crearOrdenAccion, undefined);
  const [v, setV] = useState<Record<string, string>>(estado?.valores ?? inicial);
  const [todosCampos, setTodosCampos] = useState(false);
  const err = estado?.errores ?? {};
  // FB-344: choferes y dominios de todos los fleteros, para ir del chofer (o del dominio) al fletero
  const norm = (t: string | undefined) => (t ?? "").trim().replace(/\s+/g, " ").toUpperCase();
  const fleterosDe = (campo: "choferes" | "equipos", t: string) =>
    Object.entries(op.datosFleteros).filter(([, d]) => campo === "choferes" ? d.choferes.some((c) => norm(c.nombre) === norm(t)) : d.equipos.some((q) => norm(q.dominio) === norm(t))).map(([id]) => id);
  const nombreFletero = (id: string) => op.transportistas.find((x) => x.valor === id)?.etiqueta ?? "";
  const poner = (k: string, val: string) => setV((p) => {
    const n = { ...p, [k]: val };
    if (p.tipoTransporte === "CONTRATADO") {
      const d = (id: string | undefined) => op.datosFleteros[id ?? ""];
      // Con un solo chofer / equipo, el fletero los completa solo
      const completar = (x: Record<string, string>) => {
        const f = d(x.transportistaId);
        if (!f) return;
        if (!x.choferTexto && f.choferes.length === 1) { x.choferTexto = f.choferes[0].nombre; x.choferCuil = f.choferes[0].cuil; }
        if (!x.patente && f.equipos.length === 1) { x.patente = f.equipos[0].dominio; x.acoplado = f.equipos[0].acoplado; }
      };
      if (k === "transportistaId") {
        // Al cambiar de fletero, se borran el chofer y el dominio que eran de otro fletero
        const f = d(val);
        if (n.choferTexto && fleterosDe("choferes", n.choferTexto).length && !f?.choferes.some((c) => norm(c.nombre) === norm(n.choferTexto))) { n.choferTexto = ""; n.choferCuil = ""; }
        if (n.patente && fleterosDe("equipos", n.patente).length && !f?.equipos.some((q) => norm(q.dominio) === norm(n.patente))) { n.patente = ""; n.acoplado = ""; }
        completar(n);
      }
      if (k === "choferTexto") {
        const ids = fleterosDe("choferes", val);
        const id = ids.includes(n.transportistaId ?? "") ? n.transportistaId! : ids.length === 1 ? ids[0] : "";
        const c = d(id)?.choferes.find((x) => norm(x.nombre) === norm(val));
        if (c) { n.choferCuil = c.cuil || n.choferCuil || ""; if (id !== n.transportistaId) { n.transportistaId = id; if (n.patente && !d(id)?.equipos.some((q) => norm(q.dominio) === norm(n.patente))) { n.patente = ""; n.acoplado = ""; } } completar(n); }
      }
      if (k === "patente") {
        const ids = fleterosDe("equipos", val);
        const id = ids.includes(n.transportistaId ?? "") ? n.transportistaId! : ids.length === 1 ? ids[0] : "";
        const q = d(id)?.equipos.find((x) => norm(x.dominio) === norm(val));
        if (q) { n.acoplado = q.acoplado || n.acoplado || ""; if (id !== n.transportistaId) { n.transportistaId = id; if (n.choferTexto && !d(id)?.choferes.some((c) => norm(c.nombre) === norm(n.choferTexto))) { n.choferTexto = ""; n.choferCuil = ""; } } completar(n); }
      }
    }
    // FB-344: el chofer trae su equipo asignado y el equipo su chofer (si tienen uno)
    if (k === "unidadId") n.choferId = op.unidades.find((u) => u.valor === val)?.chofer || p.choferId || "";
    // FB-317: si el campo elegido no tiene el cereal nuevo, se limpia
    if (k === "productoId" && val && !todosCampos && p.campoId && !op.campos.find((c) => c.valor === p.campoId)?.cereales.includes(val) && op.campos.some((c) => c.cereales.includes(val))) n.campoId = "";
    if (k === "choferId") n.unidadId = op.choferes.find((c) => c.valor === val)?.unidad || p.unidadId || "";
    return n;
  });
  const propio = v.tipoTransporte !== "CONTRATADO";
  // FB-317: con el cereal elegido, solo los campos que lo tienen cultivado (si ninguno lo tiene, todos)
  const conCereal = v.productoId ? op.campos.filter((c) => c.cereales.includes(v.productoId)) : [];
  const filtrar = !!v.productoId && !todosCampos && conCereal.length > 0;
  const listaCampos = filtrar ? [...conCereal, ...op.campos.filter((c) => c.valor === v.campoId && !conCereal.includes(c))] : op.campos;
  const cereal = op.productos.find((p) => p.valor === v.productoId)?.etiqueta ?? "";
  const Sel = ({ k, label, lista, req, vacio = "Elegí…" }: { k: string; label: string; lista: Op[]; req?: boolean; vacio?: string }) => (
    <Campo label={label} req={req} error={err[k]}><select name={k} value={v[k] ?? ""} onChange={(e) => poner(k, e.target.value)} className={`input ${err[k] ? "!border-red-400" : ""}`}><option value="">{vacio}</option>{lista.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></Campo>
  );
  const Txt = ({ k, label, tipo = "text", ph, modo, req }: { k: string; label: string; tipo?: string; ph?: string; modo?: "numeric" | "decimal"; req?: boolean }) => (
    <Campo label={label} req={req} error={err[k]}><input name={k} type={tipo} inputMode={modo} placeholder={ph} value={v[k] ?? ""} onChange={(e) => poner(k, e.target.value)} className={`input ${err[k] ? "!border-red-400" : ""}`} /></Campo>
  );
  return (
    <form action={enviar} className="space-y-5">
      {estado?.mensaje && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</p>}
      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <legend className="px-1 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-800">Carga</legend>
        {Txt({ k: "fecha", label: "Fecha", tipo: "date", req: true })}
        {Sel({ k: "productoId", label: "Cereal", lista: op.productos, req: true })}
        <div>
          {Sel({ k: "campoId", label: filtrar ? `Campo (origen) · con ${cereal}` : "Campo (origen)", lista: listaCampos, req: true, vacio: !v.productoId ? "Elegí primero el cereal… (o un campo)" : "Elegí…" })}
          {v.productoId && (conCereal.length === 0
            ? <span className="mt-1 block text-xs text-amber-700">Ningún campo tiene {cereal} cultivado: se muestran todos.</span>
            : <label className="mt-1 flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={todosCampos} onChange={(e) => setTodosCampos(e.target.checked)} /> Mostrar todos los campos</label>)}
        </div>
        {Txt({ k: "contratista", label: "Contratista", ph: "Quién cosecha" })}
        {Sel({ k: "destinoId", label: "Destino", lista: op.lugares, req: true })}
      </fieldset>
      <fieldset className="tarjeta space-y-4 p-4">
        <legend className="px-1 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-800">Transporte</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-1"><input type="radio" name="tipoTransporte" value="PROPIO" checked={propio} onChange={() => poner("tipoTransporte", "PROPIO")} /> Propio</label>
          <label className="flex items-center gap-1"><input type="radio" name="tipoTransporte" value="CONTRATADO" checked={!propio} onChange={() => poner("tipoTransporte", "CONTRATADO")} /> Tercero (fletero)</label>
          {err.tipoTransporte && <span className="text-xs text-red-600">{err.tipoTransporte}</span>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {propio ? (<>
            {Sel({ k: "unidadId", label: "Patente chasis (equipo)", lista: op.unidades })}
            {Sel({ k: "choferId", label: "Chofer", lista: op.choferes })}
          </>) : (<>
            {Sel({ k: "transportistaId", label: "Transporte (fletero)", lista: op.transportistas, req: true })}
            {/* FB-344: el chofer y el dominio se eligen de los del fletero; si se elige primero el chofer o el dominio, completa el fletero */}
            <datalist id="choferes-fletero">{(v.transportistaId && op.datosFleteros[v.transportistaId] ? [[v.transportistaId, op.datosFleteros[v.transportistaId]] as const] : Object.entries(op.datosFleteros)).flatMap(([id, d]) => d.choferes.map((c) => <option key={`${id}-${c.nombre}`} value={c.nombre}>{v.transportistaId ? (c.cuil ? `CUIL ${c.cuil}` : "") : nombreFletero(id)}</option>))}</datalist>
            <datalist id="dominios-fletero">{(v.transportistaId && op.datosFleteros[v.transportistaId] ? [[v.transportistaId, op.datosFleteros[v.transportistaId]] as const] : Object.entries(op.datosFleteros)).flatMap(([id, d]) => d.equipos.map((q) => <option key={`${id}-${q.dominio}`} value={q.dominio}>{[q.acoplado && `+ ${q.acoplado}`, !v.transportistaId && nombreFletero(id)].filter(Boolean).join(" · ")}</option>))}</datalist>
            <Campo label="Chofer (nombre y apellido)" error={err.choferTexto}><input name="choferTexto" list="choferes-fletero" autoComplete="off" placeholder={v.transportistaId ? "Elegí uno del fletero o escribí" : "Elegí un chofer: completa el fletero"} value={v.choferTexto ?? ""} onChange={(e) => poner("choferTexto", e.target.value)} className="input" /></Campo>
            <Campo label="Patente chasis" error={err.patente}><input name="patente" list="dominios-fletero" autoComplete="off" placeholder={v.transportistaId ? "Elegí uno del fletero o escribí" : "Ej. AB123CD"} value={v.patente ?? ""} onChange={(e) => poner("patente", e.target.value)} className="input" /></Campo>
            {Txt({ k: "acoplado", label: "Patente acoplado", ph: "opcional" })}
            {Txt({ k: "choferCuil", label: "CUIL del chofer", ph: "20-12345678-9" })}
          </>)}
          <Campo label="Tipo" req error={err.tipoEquipo}><select name="tipoEquipo" value={v.tipoEquipo ?? ""} onChange={(e) => poner("tipoEquipo", e.target.value)} className={`input ${err.tipoEquipo ? "!border-red-400" : ""}`}><option value="">Elegí…</option>{Object.entries(TIPOS_EQUIPO_ORDEN).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
        </div>
      </fieldset>
      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-3">
        <legend className="px-1 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-800">Turno</legend>
        {Txt({ k: "hora", label: "Hora", tipo: "time" })}
        {Txt({ k: "turno", label: "Turno N°", modo: "numeric", ph: "1, 2, 3…" })}
        {Txt({ k: "observaciones", label: "Observaciones" })}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primario" disabled={pend}>{pend ? "Guardando…" : "Guardar orden y crear el viaje"}</button>
        <Link href={`/viajes/turnos?dia=${v.fecha ?? ""}`} className="btn-secundario">Cancelar</Link>
        <span className="text-xs text-gray-500">El viaje se crea con su número y queda «a completar»: el cliente, los kilos de origen y las tarifas se completan después en el viaje.</span>
      </div>
    </form>
  );
}

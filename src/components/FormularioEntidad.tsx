"use client";
import { useActionState, useId, useState } from "react";
import Link from "next/link";
import { CampoMonto } from "./CampoMonto";
import type { CampoDef, EntidadDef, Opcion } from "@/lib/entidades/tipos";
import { validarEntidad, type Errores } from "@/lib/entidades/validacion";
import type { EstadoForm } from "@/app/(app)/[entidad]/acciones";

interface Props {
  def: EntidadDef;
  valores: Record<string, string>;
  opciones: Record<string, Opcion[]>;
  accion: (prev: EstadoForm, form: FormData) => Promise<EstadoForm>;
  modo: "alta" | "edicion";
  soloLectura?: boolean;
  cancelarHref: string;
  /** FB-185: secciones que van al final, después de `entre` (ej. «Otros» del campo, después de sus contratos). Sus
   *  campos y el botón Guardar siguen siendo de este formulario (atributo `form`), aunque estén fuera de él. */
  alFinal?: string[];
  entre?: React.ReactNode;
}

export function FormularioEntidad({ def, valores, opciones, accion, modo, soloLectura, cancelarHref, alFinal = [], entre }: Props) {
  const formId = useId();
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const [erroresCliente, setErroresCliente] = useState<Errores>({});
  const errores = { ...(estado?.errores ?? {}), ...erroresCliente };
  // Tras un error del servidor React resetea el formulario: se recargan los valores enviados.
  const vals = estado?.valores ?? valores;

  const secciones: { nombre: string; campos: CampoDef[] }[] = [];
  for (const c of def.campos) {
    const s = c.seccion ?? "";
    let sec = secciones.find((x) => x.nombre === s);
    if (!sec) secciones.push((sec = { nombre: s, campos: [] }));
    sec.campos.push(c);
  }

  function validarAntes(e: React.FormEvent<HTMLFormElement>) {
    const fd = new FormData(e.currentTarget);
    const vals: Record<string, string> = {};
    for (const c of def.campos) vals[c.nombre] = String(fd.get(c.nombre) ?? "");
    const { errores } = validarEntidad(def, vals, modo);
    setErroresCliente(errores);
    if (Object.keys(errores).length) e.preventDefault();
  }

  const seccion = (s: { nombre: string; campos: CampoDef[] }) => (
    <fieldset key={s.nombre} className="tarjeta p-4 md:p-5">
      {s.nombre && <legend className="px-1 text-sm font-semibold text-gray-700">{s.nombre}</legend>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {s.campos.map((c) => (
          <Campo key={c.nombre} c={c} valor={vals[c.nombre] ?? ""} opciones={opciones[c.nombre] ?? c.opciones ?? []} form={formId}
            error={errores[c.nombre]} deshabilitado={soloLectura || !!c.soloLectura || (modo === "edicion" && !!c.soloAlta)} />
        ))}
      </div>
    </fieldset>
  );
  const botones = !soloLectura && (
    <div className="barra-guardar">
      <button form={formId} className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar"}</button>
      <Link href={cancelarHref} className="btn-secundario">Cancelar</Link>
    </div>
  );
  const finales = secciones.filter((s) => alFinal.includes(s.nombre));
  if (!finales.length) {
    return (
      <>
        <form id={formId} action={enviar} onSubmit={validarAntes} className="space-y-5" noValidate>
          {estado?.mensaje && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</div>}
          {secciones.map(seccion)}
          {botones}
        </form>
        {entre}
      </>
    );
  }
  return (
    <>
      <form id={formId} action={enviar} onSubmit={validarAntes} className="space-y-5" noValidate>
        {estado?.mensaje && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</div>}
        {secciones.filter((s) => !alFinal.includes(s.nombre)).map(seccion)}
      </form>
      {entre}
      <div className="mt-5 space-y-5">
        {finales.map(seccion)}
        {botones}
      </div>
    </>
  );
}

function Campo({ c, valor, opciones, error, deshabilitado, form }: { c: CampoDef; valor: string; opciones: Opcion[]; error?: string; deshabilitado: boolean; form?: string }) {
  const id = `f-${c.nombre}`;
  const clase = `input ${error ? "!border-red-400" : ""}`;
  let control: React.ReactNode;
  if (c.tipo === "textoLargo" || c.tipo === "escalas") control = <textarea id={id} form={form} name={c.nombre} defaultValue={valor} rows={c.tipo === "escalas" ? 5 : 3} placeholder={c.placeholder} className={`${clase} ${c.tipo === "escalas" ? "font-mono" : ""}`} disabled={deshabilitado} />;
  else if (c.tipo === "opcion" || c.tipo === "relacion")
    control = (
      <select id={id} form={form} name={c.nombre} defaultValue={valor} className={clase} disabled={deshabilitado}>
        <option value="">{c.requerido ? "Seleccionar…" : "— Ninguno —"}</option>
        {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
        {/* Valor cargado antes (ej. importado o de una versión anterior) que ya no está en la lista: se muestra y se conserva */}
        {valor && c.tipo === "opcion" && !opciones.some((o) => o.valor === valor) && <option value={valor}>{valor} (valor anterior)</option>}
      </select>
    );
  else if (c.tipo === "booleano")
    control = (
      <label className="flex items-center gap-2 pt-2 text-sm">
        <input type="checkbox" form={form} name={c.nombre} defaultChecked={valor === "true"} disabled={deshabilitado} className="h-4 w-4 accent-marca-600" /> {c.etiqueta}
      </label>
    );
  else if (c.tipo === "dinero")
    // Importes con puntos de miles y coma decimal mientras se escribe (FB-067)
    control = <CampoMonto id={id} form={form} name={c.nombre} defaultValue={valor} placeholder={c.placeholder} className={clase} disabled={deshabilitado} />;
  else {
    const tipoInput = c.tipo === "fecha" ? "date" : c.tipo === "email" ? "email" : c.tipo === "telefono" ? "tel" : "text";
    const modo = ["entero", "decimal", "dinero", "porcentaje"].includes(c.tipo) ? "decimal" : undefined;
    control = <input id={id} form={form} name={c.nombre} type={tipoInput} inputMode={modo} defaultValue={valor} placeholder={c.placeholder} className={clase} disabled={deshabilitado} />;
  }
  return (
    <div className={c.ancho ? "sm:col-span-2 lg:col-span-3" : ""}>
      {c.tipo !== "booleano" && (
        <label htmlFor={id} className="etiqueta">
          {c.etiqueta} {c.requerido && <span className="text-red-500">*</span>}
        </label>
      )}
      {control}
      {deshabilitado && c.soloAlta && <input type="hidden" form={form} name={c.nombre} value={valor} />}
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : c.ayuda ? <p className="mt-1 text-xs text-gray-500">{c.ayuda}</p> : null}
    </div>
  );
}

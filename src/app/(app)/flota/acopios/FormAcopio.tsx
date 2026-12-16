"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { crearAcopioAccion, movimientoAcopioAccion } from "./acciones";
import { useRouter } from "next/navigation";
import { Aviso } from "@/components/ui";

type Op = { valor: string; etiqueta: string };

export function FormNuevoAcopio({ tipo = "TANQUE" }: { tipo?: string }) {
  const [estado, enviar, pendiente] = useActionState(crearAcopioAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (estado?.ok) ref.current?.reset(); }, [estado]);
  return (
    <form ref={ref} onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); startTransition(() => enviar(d)); }} className="tarjeta space-y-3 p-4">
      <p className="font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">{tipo === "CISTERNA" ? "Nueva cisterna" : "Nuevo acopio"}</p>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block"><span className="etiqueta">Nombre *</span><input name="nombre" className="input" placeholder="Ej.: Tanque campo La Esperanza" defaultValue={estado?.valores?.nombre} /></label>
        <label className="block"><span className="etiqueta">Ubicación</span><input name="ubicacion" className="input" defaultValue={estado?.valores?.ubicacion} /></label>
        <label className="block"><span className="etiqueta">Tipo</span><select name="tipo" className="input" defaultValue={estado?.valores?.tipo ?? tipo}><option value="TANQUE">Tanque (acopio)</option><option value="CISTERNA">Cisterna</option></select></label>
        <div className="flex items-end"><button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : tipo === "CISTERNA" ? "Crear cisterna" : "Crear acopio"}</button></div>
      </div>
      {estado?.error && <Aviso tipo="error">{estado.error}</Aviso>}
      {estado?.ok && <Aviso>{estado.mensaje}</Aviso>}
    </form>
  );
}

/** FB-327: equipoDeChofer: el equipo o movilidad asignado a cada chofer (choferId → equipoId) */
/** FB-337: responsables: los responsables de las movilidades (texto), con su movilidad */
export interface OpcionesAcopio { /** FB-431: proveedor del acopio (no se pide) */ proveedorAcopio?: Op | null; equipos: Op[]; cisternas: Op[]; campos?: Op[]; esCisterna?: boolean; cultivos?: Op[]; choferes: Op[]; proveedores: Op[]; equipoDeChofer: Record<string, string>; responsables: { nombre: string; equipo: string; dominio: string }[]; precios?: Record<string, number>; insumos?: Record<string, number> }

/** Ingreso, salida (para qué se usó) o ajuste por medición. */
export function FormMovimientoAcopio({ acopioId, opciones, costo, corrige }: { acopioId: number; opciones: OpcionesAcopio; costo: number; corrige?: { id: number; tipo: string; fecha: string; valores: Record<string, string> } }) {
  const [estado, enviar, pendiente] = useActionState(movimientoAcopioAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const cv = corrige?.valores ?? {};
  const [tipo, setTipo] = useState(corrige?.tipo ?? "SALIDA");
  const [destino, setDestino] = useState(cv.destino || "EQUIPO");
  // FB-402: qué se cargó (gasoil común, Euro u otro insumo) y su último precio
  const [producto, setProducto] = useState(cv.producto || "GAS OIL");
  const [insumo, setInsumo] = useState("");
  const otro = tipo === "SALIDA" && producto === "OTRO";
  // FB-379: carga a cuenta del canje de cereal
  const [canje, setCanje] = useState(cv.porCanje === "1");
  // FB-327: al elegir el chofer se propone su equipo / movilidad (se puede cambiar)
  const respIni = cv.responsable ? opciones.responsables.findIndex((r) => r.nombre === cv.responsable && r.equipo === cv.equipoId) : -1;
  const [chofer, setChofer] = useState(cv.choferId ? `c:${cv.choferId}` : respIni >= 0 ? `r:${respIni}` : ""), [equipo, setEquipo] = useState(cv.equipoId ?? "");
  // Al registrar, el formulario se vuelve a armar vacío (sin perder qué movimiento y destino se estaban cargando)
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    if (!estado?.ok) return;
    if (corrige) { router.replace(`/flota/acopios/${acopioId}?corregido=1`); return; } // FB-340: sale del modo corrección
    setVuelta((n) => n + 1); setChofer(""); setEquipo("");
  }, [estado, corrige, router, acopioId]);
  const v = estado?.ok ? {} : estado?.valores ?? cv;
  const hoy = new Date().toISOString().slice(0, 10);
  // FB-431: en el acopio de un proveedor, el proveedor no se pide (va el del acopio)
  const pa = opciones.proveedorAcopio;
  const campoProveedor = pa ? (
    <div><span className="etiqueta">Proveedor</span><p className="rounded-md bg-gray-50 px-3 py-2 text-sm font-medium">{pa.etiqueta} <span className="text-xs font-normal text-gray-500">(el del acopio)</span></p><input type="hidden" name="proveedorId" value={pa.valor} /></div>
  ) : (
    <label className="block"><span className="etiqueta">Proveedor{canje ? " *" : ""}</span><select name="proveedorId" className="input" defaultValue={v.proveedorId ?? ""}><option value="">—</option>{opciones.proveedores.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
  );
  return (
    <form key={vuelta} ref={ref} onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); startTransition(() => enviar(d)); }} className="tarjeta space-y-3 p-4">
      <input type="hidden" name="acopioId" value={acopioId} />
      <input type="hidden" name="tipo" value={tipo} />
      {corrige && <>
        <input type="hidden" name="corrigeId" value={corrige.id} />
        <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">Corrigiendo {corrige.tipo === "INGRESO" ? "el ingreso" : "la salida"} del {corrige.fecha.split("-").reverse().join("/")}: cambiá lo que esté mal y tocá <b>Guardar corrección</b>. Se anula el original y queda el corregido. <a href={`/flota/acopios/${acopioId}`} className="font-medium underline">Cancelar</a></p>
      </>}
      <div className="flex flex-wrap gap-2">
        {[["SALIDA", "Salida (uso)"], ["INGRESO", "Ingreso de litros"], ["AJUSTE", "Ajuste por medición"]].filter(([k]) => !corrige || k === corrige.tipo).map(([k, t]) => (
          <button key={k} type="button" onClick={() => setTipo(k)} className={tipo === k ? "btn-primario" : "btn-secundario"}>{t}</button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <label className="block"><span className="etiqueta">Fecha *</span><input type="date" name="fecha" defaultValue={v.fecha ?? hoy} className="input" /></label>
        {tipo === "AJUSTE" ? (
          <>
            <label className="block"><span className="etiqueta">Litros medidos en el tanque *</span><input name="litrosMedidos" inputMode="decimal" className="input" defaultValue={v.litrosMedidos} /></label>
            <label className="block sm:col-span-2"><span className="etiqueta">Motivo *</span><input name="motivo" className="input" defaultValue={v.motivo} placeholder="Ej.: medición con varilla" /></label>
          </>
        ) : otro ? null : (
          <label className="block"><span className="etiqueta">Litros *</span><input name="litros" inputMode="decimal" className="input" defaultValue={v.litros} /></label>
        )}
        {tipo === "SALIDA" && (
          <>
            <label className="block"><span className="etiqueta">Producto *</span><select name="producto" className="input" value={producto} onChange={(e) => { setProducto(e.target.value); if (e.target.value === "OTRO") setDestino("EQUIPO"); }}>
              <option value="GAS OIL">Gasoil común</option><option value="EURO">Euro</option>{!corrige && <option value="OTRO">Otro insumo (urea, agua destilada…)</option>}
            </select></label>
            {otro ? (
              <>
                <label className="block"><span className="etiqueta">Insumo *</span><input name="insumo" list="insumos-acopio" className="input" value={insumo} onChange={(e) => setInsumo(e.target.value)} placeholder="Ej. UREA" /></label>
                <datalist id="insumos-acopio">{Object.keys(opciones.insumos ?? {}).map((k) => <option key={k} value={k} />)}</datalist>
                <label className="block"><span className="etiqueta">Cantidad *</span><input name="cantidad" inputMode="decimal" className="input" defaultValue={v.cantidad} /></label>
                <label className="block"><span className="etiqueta">Precio por unidad *</span><input key={`pi-${insumo.trim().toUpperCase()}`} name="precioUnitario" inputMode="decimal" className="input" defaultValue={v.precioUnitario ?? (opciones.insumos?.[insumo.trim().toUpperCase()] ? String(opciones.insumos[insumo.trim().toUpperCase()]).replace(".", ",") : "")} /></label>
              </>
            ) : (
              <label className="block"><span className="etiqueta">Precio por litro (último cargado)</span><input key={`p-${producto}`} name="precioLitro" inputMode="decimal" className="input" defaultValue={v.precioLitro ?? (opciones.precios?.[producto] ? String(opciones.precios[producto]).replace(".", ",") : "")} placeholder="vacío = costo promedio" /></label>
            )}
            <label className="block"><span className="etiqueta">Remito (se puede completar después)</span><input name="comprobante" className="input" defaultValue={v.comprobante} placeholder="Ej. 0065-00022176" /></label>
            <label className="block"><span className="etiqueta">Factura (cuando llegue)</span><input name="factura" className="input" defaultValue={v.factura} placeholder="Ej. 61-2862" /></label>
            <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" name="porCanje" value="1" checked={canje} onChange={(e) => setCanje(e.target.checked)} /> A cuenta del canje de cereal</label>
            {campoProveedor}
          </>
        )}
        {tipo === "INGRESO" && (
          <>
            <label className="block"><span className="etiqueta">Precio por litro *</span><input name="precioLitro" inputMode="decimal" className="input" defaultValue={v.precioLitro} /></label>
            <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" name="porCanje" value="1" checked={canje} onChange={(e) => setCanje(e.target.checked)} /> A cuenta del canje de cereal</label>
            {campoProveedor}
            <label className="block"><span className="etiqueta">Comprobante</span><input name="comprobante" className="input" defaultValue={v.comprobante} /></label>
          </>
        )}
        {tipo === "SALIDA" && (
          <div className="block sm:col-span-2">
            <span className="etiqueta">¿Para qué se usó? *</span>
            <input type="hidden" name="destino" value={destino} />
            <div className="flex flex-wrap gap-3 pt-2 text-sm">
              {(otro ? [["EQUIPO", "Equipo / camioneta"]] : [["EQUIPO", "Equipo / camioneta"], ...(opciones.esCisterna ? [["CAMPO", "Campo (gasto del campo)"]] : []), ["CISTERNA", "Cisterna"], ["OTRO", "Otro"]]).map(([k, t]) => (
                <label key={k} className="flex items-center gap-1"><input type="radio" name="destinoOpcion" value={k} checked={destino === k} onChange={() => setDestino(k)} /> {t}</label>
              ))}
            </div>
          </div>
        )}
      </div>
      {tipo === "SALIDA" && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {destino === "EQUIPO" && (
            <>
              {/* FB-337: chofer cargado (c:id) o responsable de una movilidad (r:índice) */}
              <input type="hidden" name="choferId" value={chofer.startsWith("c:") ? chofer.slice(2) : ""} />
              <input type="hidden" name="responsable" value={chofer.startsWith("r:") ? opciones.responsables[Number(chofer.slice(2))]?.nombre ?? "" : ""} />
              <label className="block"><span className="etiqueta">Chofer / responsable</span><select className="input" value={chofer || (v.choferId ? `c:${v.choferId}` : "")} onChange={(e) => {
                const val = e.target.value; setChofer(val);
                const eq = val.startsWith("c:") ? opciones.equipoDeChofer[val.slice(2)] : val.startsWith("r:") ? opciones.responsables[Number(val.slice(2))]?.equipo : undefined;
                if (eq) setEquipo(eq);
              }}><option value="">—</option>
                {opciones.choferes.length > 0 && <optgroup label="Choferes">{opciones.choferes.map((o) => <option key={o.valor} value={`c:${o.valor}`}>{o.etiqueta}</option>)}</optgroup>}
                {opciones.responsables.length > 0 && <optgroup label="Responsables de movilidades">{opciones.responsables.map((r, i) => <option key={i} value={`r:${i}`}>{r.nombre} ({r.dominio})</option>)}</optgroup>}
              </select></label>
              <label className="block sm:col-span-2"><span className="etiqueta">Equipo / movilidad (dominio) *</span><select name="equipoId" className="input" value={equipo || v.equipoId || ""} onChange={(e) => setEquipo(e.target.value)}><option value="">Elegí…</option>{opciones.equipos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>{chofer && equipo && (chofer.startsWith("c:") ? opciones.equipoDeChofer[chofer.slice(2)] : opciones.responsables[Number(chofer.slice(2))]?.equipo) === equipo && <span className="text-xs text-gray-500">El asignado {chofer.startsWith("r:") ? "al responsable" : "al chofer"}</span>}</label>
              <label className="block"><span className="etiqueta">Odómetro (km)</span><input name="odometro" inputMode="numeric" className="input" defaultValue={v.odometro} /></label>
            </>
          )}
          {/* FB-322: la cisterna recibe los litros como ingreso y después informa su uso */}
          {destino === "CISTERNA" && (opciones.cisternas.length
            ? <label className="block sm:col-span-2"><span className="etiqueta">Cisterna *</span><select name="cisternaId" className="input" defaultValue={v.cisternaId ?? ""}><option value="">Elegí…</option>{opciones.cisternas.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
            : <p className="text-sm text-amber-700 sm:col-span-2">No hay cisternas cargadas: creá una en Acopio de combustible (tipo «Cisterna»).</p>)}
          {/* FB-373: desde una cisterna, el combustible se puede imputar como gasto del campo (en la campaña de la fecha) */}
          {destino === "CAMPO" && (
            <label className="block sm:col-span-2"><span className="etiqueta">Campo *</span><select name="campoId" className="input" defaultValue={v.campoId ?? ""}><option value="">Elegí…</option>{(opciones.campos ?? []).map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select><span className="text-xs text-gray-500">Queda como gasto de combustible del campo (se reparte por hectáreas), al costo promedio de la cisterna.</span></label>
          )}
          {destino === "OTRO" && (
            <label className="block sm:col-span-2"><span className="etiqueta">¿Para qué? (opcional; el dominio si es un vehículo)</span><input name="destinoTexto" className="input" defaultValue={v.destinoTexto} placeholder="Ej.: camioneta AB123CD de un contratista" /></label>
          )}
          <label className="block sm:col-span-2"><span className="etiqueta">Observaciones</span><input name="observaciones" className="input" defaultValue={v.observaciones} /></label>
        </div>
      )}
      {tipo === "SALIDA" && <p className="text-xs text-gray-500">{otro ? "El insumo queda en los movimientos del acopio (sin litros) y como gasto del equipo; a cuenta del canje, descuenta del crédito. " : "Sale al precio por litro indicado (se propone el último cargado de ese producto); si se deja vacío, "}Sale al costo promedio del acopio ({costo > 0 ? `$ ${costo.toLocaleString("es-AR", { maximumFractionDigits: 2 })} por litro` : "todavía sin costo"}). Si es un equipo queda como carga de combustible del equipo; si es una cisterna, entra a la cisterna (al mismo costo) y desde ahí se informa su uso.</p>}
      <div className="flex items-center gap-3">
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : corrige ? "Guardar corrección" : "Registrar"}</button>
      </div>
      {estado?.error && <Aviso tipo="error">{estado.error}</Aviso>}
      {estado?.ok && <Aviso>{estado.mensaje}</Aviso>}
    </form>
  );
}

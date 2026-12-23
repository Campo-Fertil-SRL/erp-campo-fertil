"use client";
import { useActionState } from "react";
import type { EstadoArca } from "./acciones";

type Accion = (p: EstadoArca, f: FormData) => Promise<EstadoArca>;

/** Botones de una razón social: generar pedido, subir certificado y probar conexión (FB-285). */
export function FormArca({ id, accion, tienePedido, tieneCertificado, sucursalCpe, sucursalCpeCampo, amb = "produccion", cg }: { id: number; accion: Accion; tienePedido: boolean; tieneCertificado: boolean; sucursalCpe?: number | null; sucursalCpeCampo?: number | null; amb?: "produccion" | "homologacion"; cg?: { iibb: string | null; pto: number | null; actividad: number | null } }) {
  const [estado, enviar, pend] = useActionState(accion, undefined);
  // FB-466: el mismo circuito para el certificado del ambiente de pruebas de ARCA
  const ambiente = <input type="hidden" name="amb" value={amb} />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <form action={enviar}><input type="hidden" name="razonSocialId" value={id} /><input type="hidden" name="op" value="pedido" />{ambiente}
          <button className="btn-secundario" disabled={pend}>{tienePedido ? "1. Volver a generar el pedido" : "1. Generar pedido de certificado"}</button>
        </form>
        {tienePedido && <a className="btn-secundario" href={`/api/arca/pedido/${id}?amb=${amb}`}>Descargar pedido (.csr)</a>}
      </div>
      {tienePedido && (
        <form action={enviar} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="razonSocialId" value={id} /><input type="hidden" name="op" value="certificado" />{ambiente}
          <label className="text-sm">3. Certificado de ARCA (.crt): <input type="file" name="archivo" accept=".crt,.pem,.cer,text/plain" className="ml-1 text-sm" /></label>
          <button className="btn-secundario" disabled={pend}>Subir certificado</button>
        </form>
      )}
      {tieneCertificado && (
        <form action={enviar}><input type="hidden" name="razonSocialId" value={id} /><input type="hidden" name="op" value="probar" />{ambiente}
          <button className="btn-primario" disabled={pend}>{pend ? "Consultando ARCA…" : "5. Probar conexión"}</button>
        </form>
      )}
      {/* FB-465: sucursal con la que esta razón social emite las cartas de porte */}
      {tieneCertificado && amb === "produccion" && (
        <form action={enviar} className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="razonSocialId" value={id} /><input type="hidden" name="op" value="sucursal" />
          <label>Sucursal de las cartas de porte desde la planta (acopio): <input name="sucursalCpe" defaultValue={sucursalCpe ?? 1} inputMode="numeric" className="input ml-1 inline-block w-24" /></label>
          <label>desde el campo (productor): <input name="sucursalCpeCampo" defaultValue={sucursalCpeCampo ?? ""} placeholder="ej. 0" inputMode="numeric" className="input ml-1 inline-block w-24" /></label>
          <button className="btn-secundario" disabled={pend}>Guardar sucursal</button>
        </form>
      )}
      {/* FB-468: las sucursales que ya usó en ARCA */}
      {tieneCertificado && amb === "produccion" && (
        <form action={enviar}><input type="hidden" name="razonSocialId" value={id} /><input type="hidden" name="op" value="sucursales" />
          <button className="btn-secundario" disabled={pend}>{pend ? "Consultando ARCA…" : "Ver mis sucursales en ARCA"}</button>
        </form>
      )}
      {/* FB-469: datos para la certificación de granos (servicio wslpg de ARCA) */}
      {tieneCertificado && amb === "produccion" && (
        <div className="space-y-2 border-t pt-3">
          <p className="text-sm font-medium">Certificación de granos (certificados de depósito, retiros y transferencias)</p>
          <form action={enviar} className="flex flex-wrap items-end gap-2 text-sm">
            <input type="hidden" name="razonSocialId" value={id} /><input type="hidden" name="op" value="certificacion" />
            <label className="block"><span className="etiqueta">N° de ingresos brutos</span><input name="iibbCg" defaultValue={cg?.iibb ?? ""} inputMode="numeric" className="input w-44" /></label>
            <label className="block"><span className="etiqueta">Punto de emisión</span><input name="ptoEmisionCg" defaultValue={cg?.pto ?? 1} inputMode="numeric" className="input w-24" /></label>
            <label className="block"><span className="etiqueta">Actividad de depositario (código)</span><input name="actividadCg" defaultValue={cg?.actividad ?? ""} inputMode="numeric" className="input w-24" /></label>
            <button className="btn-secundario" disabled={pend}>Guardar datos de certificación</button>
          </form>
          <form action={enviar}><input type="hidden" name="razonSocialId" value={id} /><input type="hidden" name="op" value="actividades" />
            <button className="btn-secundario" disabled={pend}>{pend ? "Consultando ARCA…" : "Ver mis actividades en ARCA"}</button>
          </form>
        </div>
      )}
      {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
    </div>
  );
}

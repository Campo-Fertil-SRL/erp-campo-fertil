"use client";
import { useActionState } from "react";
import type { EstadoArca } from "./acciones";

type Accion = (p: EstadoArca, f: FormData) => Promise<EstadoArca>;

/** Botones de una razón social: generar pedido, subir certificado y probar conexión (FB-285). */
export function FormArca({ id, accion, tienePedido, tieneCertificado, sucursalCpe, amb = "produccion" }: { id: number; accion: Accion; tienePedido: boolean; tieneCertificado: boolean; sucursalCpe?: number | null; amb?: "produccion" | "homologacion" }) {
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
          <label>Sucursal para emitir cartas de porte: <input name="sucursalCpe" defaultValue={sucursalCpe ?? 1} inputMode="numeric" className="input ml-1 inline-block w-24" /></label>
          <button className="btn-secundario" disabled={pend}>Guardar sucursal</button>
        </form>
      )}
      {/* FB-468: las sucursales que ya usó en ARCA */}
      {tieneCertificado && amb === "produccion" && (
        <form action={enviar}><input type="hidden" name="razonSocialId" value={id} /><input type="hidden" name="op" value="sucursales" />
          <button className="btn-secundario" disabled={pend}>{pend ? "Consultando ARCA…" : "Ver mis sucursales en ARCA"}</button>
        </form>
      )}
      {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
    </div>
  );
}

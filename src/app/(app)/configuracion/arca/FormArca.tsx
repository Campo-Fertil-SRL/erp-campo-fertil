"use client";
import { useActionState } from "react";
import type { EstadoArca } from "./acciones";

type Accion = (p: EstadoArca, f: FormData) => Promise<EstadoArca>;

/** Botones de una razón social: generar pedido, subir certificado y probar conexión (FB-285). */
export function FormArca({ id, accion, tienePedido, tieneCertificado }: { id: number; accion: Accion; tienePedido: boolean; tieneCertificado: boolean }) {
  const [estado, enviar, pend] = useActionState(accion, undefined);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <form action={enviar}><input type="hidden" name="razonSocialId" value={id} /><input type="hidden" name="op" value="pedido" />
          <button className="btn-secundario" disabled={pend}>{tienePedido ? "1. Volver a generar el pedido" : "1. Generar pedido de certificado"}</button>
        </form>
        {tienePedido && <a className="btn-secundario" href={`/api/arca/pedido/${id}`}>Descargar pedido (.csr)</a>}
      </div>
      {tienePedido && (
        <form action={enviar} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="razonSocialId" value={id} /><input type="hidden" name="op" value="certificado" />
          <label className="text-sm">3. Certificado de ARCA (.crt): <input type="file" name="archivo" accept=".crt,.pem,.cer,text/plain" className="ml-1 text-sm" /></label>
          <button className="btn-secundario" disabled={pend}>Subir certificado</button>
        </form>
      )}
      {tieneCertificado && (
        <form action={enviar}><input type="hidden" name="razonSocialId" value={id} /><input type="hidden" name="op" value="probar" />
          <button className="btn-primario" disabled={pend}>{pend ? "Consultando ARCA…" : "5. Probar conexión"}</button>
        </form>
      )}
      {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
    </div>
  );
}

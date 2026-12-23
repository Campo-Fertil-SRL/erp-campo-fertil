"use client";
// FB-469: el formulario que emite un certificado en ARCA. Se manda sin resetear los campos, así un error de ARCA no
// borra lo cargado.
import { useActionState, useRef, useTransition } from "react";
import { emitirCertificadoAccion, revisarCertificadoAccion, type EstadoCertificado, type EstadoRevision } from "./acciones";

export function FormEmitir({ children, boton, confirmar, className = "" }: { children: React.ReactNode; boton: string; confirmar: string; className?: string }) {
  const [estado, emitir, pend] = useActionState<EstadoCertificado, FormData>(emitirCertificadoAccion, undefined);
  const [revision, revisar, revisando] = useActionState<EstadoRevision, FormData>(revisarCertificadoAccion, undefined);
  const [, empezar] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} className={`certificados-form ${className}`} onSubmit={(e) => { e.preventDefault(); if (!window.confirm(confirmar)) return; const fd = new FormData(e.currentTarget); empezar(() => emitir(fd)); }}>
      {estado?.error && <p className="certificados-error">{estado.error}</p>}
      {children}
      {/* FB-470: revisar sin emitir */}
      {revision?.error && <p className="certificados-error">{revision.error}</p>}
      {revision?.resumen && (
        <div className="certificados-revision"><b>Así se mandaría a ARCA (todavía no se emitió nada):</b><ul>{revision.resumen.map((l, i) => <li key={i}>{l}</li>)}</ul></div>
      )}
      <div className="certificados-acciones">
        <button type="button" className="btn-secundario" disabled={revisando || pend} onClick={() => { if (form.current) { const fd = new FormData(form.current); empezar(() => revisar(fd)); } }}>{revisando ? "Revisando…" : "Revisar sin emitir"}</button>
        <button className="btn-primario" disabled={pend}>{pend ? "Emitiendo en ARCA…" : boton}</button>
      </div>
    </form>
  );
}

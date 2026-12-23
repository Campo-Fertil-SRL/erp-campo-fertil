"use client";
// FB-469: el formulario que emite un certificado en ARCA. Se manda sin resetear los campos, así un error de ARCA no
// borra lo cargado.
import { useActionState, useTransition } from "react";
import { emitirCertificadoAccion, type EstadoCertificado } from "./acciones";

export function FormEmitir({ children, boton, confirmar, className = "" }: { children: React.ReactNode; boton: string; confirmar: string; className?: string }) {
  const [estado, emitir, pend] = useActionState<EstadoCertificado, FormData>(emitirCertificadoAccion, undefined);
  const [, empezar] = useTransition();
  return (
    <form className={`certificados-form ${className}`} onSubmit={(e) => { e.preventDefault(); if (!window.confirm(confirmar)) return; const fd = new FormData(e.currentTarget); empezar(() => emitir(fd)); }}>
      {estado?.error && <p className="certificados-error">{estado.error}</p>}
      {children}
      <div className="certificados-acciones"><button className="btn-primario" disabled={pend}>{pend ? "Emitiendo en ARCA…" : boton}</button></div>
    </form>
  );
}

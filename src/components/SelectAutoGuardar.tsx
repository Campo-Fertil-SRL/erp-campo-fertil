"use client";
import type { SelectHTMLAttributes } from "react";

/**
 * Select que guarda solo al elegir una opción (FB-114): envía su formulario en el momento, sin un botón «Guardar»
 * aparte que se pueda pasar por alto.
 */
export function SelectAutoGuardar(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

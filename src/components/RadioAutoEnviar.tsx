"use client";
import type { InputHTMLAttributes } from "react";

/** Opción (radio) que envía su formulario al tildarla (FB-136), sin tener que tocar «Filtrar». */
export function RadioAutoEnviar(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  return <input {...props} type="radio" onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

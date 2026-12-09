"use client";
import { useEffect, useState } from "react";

// FB-166: cada usuario elige el tamaño de letra de todo el sistema (se recuerda en ese navegador). Todo está en rem,
// así que agranda o achica en proporción sin romper el diseño. FB-352: dos tamaños más chicos (más chica y mínima).
const TAMANOS = [["minima", "Letra mínima"], ["muy-chica", "Letra más chica"], ["chica", "Letra chica"], ["", "Letra normal"], ["grande", "Letra grande"], ["muy-grande", "Letra muy grande"]] as const;

export function TamanoLetra() {
  const [t, setT] = useState("");
  useEffect(() => { setT(document.documentElement.dataset.letra ?? ""); }, []);
  const i = Math.max(0, TAMANOS.findIndex(([k]) => k === t));
  const elegir = (k: string) => {
    setT(k);
    if (k) document.documentElement.dataset.letra = k; else delete document.documentElement.dataset.letra;
    try { if (k) localStorage.setItem("tamano-letra", k); else localStorage.removeItem("tamano-letra"); } catch { /* sin almacenamiento */ }
  };
  const b = "rounded px-2 py-1 font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-40";
  return (
    <div className="flex items-center gap-0.5 rounded-md border border-gray-200 bg-white text-sm" role="group" aria-label={`Tamaño de letra: ${TAMANOS[i][1]}`} title={`Tamaño de letra: ${TAMANOS[i][1].toLowerCase()}`}>
      <button type="button" className={b} onClick={() => elegir(TAMANOS[i - 1][0])} disabled={i === 0} aria-label="Achicar la letra">A−</button>
      <button type="button" className={`${b} ${t ? "text-marca-700" : ""}`} onClick={() => elegir("")} aria-label="Letra normal">A</button>
      <button type="button" className={`${b} text-base`} onClick={() => elegir(TAMANOS[i + 1][0])} disabled={i === TAMANOS.length - 1} aria-label="Agrandar la letra">A+</button>
    </div>
  );
}

"use client";
// FB-414: un botón que abre su contenido (un formulario) en una ventana emergente; se cierra con la ×, tocando afuera o con Esc.
import { useEffect, useState } from "react";

export function VentanaEmergente({ etiqueta, titulo, children, clase = "btn-primario", ancho = "max-w-[95vw]" }: { etiqueta: React.ReactNode; titulo: React.ReactNode; children: React.ReactNode; clase?: string; /** FB-438: ancho máximo de la ventana (clase de Tailwind) */ ancho?: string }) {
  const [abierta, setAbierta] = useState(false);
  useEffect(() => {
    if (!abierta) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierta(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [abierta]);
  return (
    <>
      <button type="button" className={clase} onClick={() => setAbierta(true)}>{etiqueta}</button>
      {abierta && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-label={typeof titulo === "string" ? titulo : undefined} onClick={(e) => { if (e.target === e.currentTarget) setAbierta(false); }}>
          <div className={`flex max-h-[92vh] w-full ${ancho} flex-col overflow-auto rounded-lg bg-white p-4 shadow-xl`}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="font-semibold">{titulo}</h3>
              <button type="button" className="text-xl leading-none text-gray-500" aria-label="Cerrar" onClick={() => setAbierta(false)}>×</button>
            </div>
            {children}
          </div>
        </div>
      )}
    </>
  );
}

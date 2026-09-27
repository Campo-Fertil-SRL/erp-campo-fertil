"use client";
// Error inesperado en una pantalla: mensaje claro, sin detalles técnicos, con opción de reintentar.
// El detalle queda en el registro del servidor (docker compose logs app); el código sirve para buscarlo.
import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPantalla({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="tarjeta mx-auto mt-10 max-w-lg p-8 text-center">
      <h1 className="mb-2 text-lg font-semibold">Algo salió mal al mostrar esta pantalla</h1>
      <p className="mb-1 text-sm text-gray-600">No se perdió ningún dato. Probá de nuevo; si vuelve a pasar, avisá al administrador indicando qué estabas haciendo.</p>
      {error.digest && <p className="mb-5 text-xs text-gray-500">Código del error: {error.digest}</p>}
      <div className="flex justify-center gap-2">
        <button onClick={reset} className="btn-primario">Reintentar</button>
        <Link href="/" className="btn-secundario">Ir al inicio</Link>
      </div>
    </div>
  );
}

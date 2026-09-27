// Se muestra mientras se carga una pantalla (en conexiones lentas el usuario ve que el ERP está trabajando).
export default function Cargando() {
  return (
    <div role="status" aria-live="polite" className="animate-pulse">
      <span className="sr-only">Cargando…</span>
      <div className="mb-2 h-7 w-56 rounded bg-gray-200" />
      <div className="mb-6 h-4 w-80 max-w-full rounded bg-gray-100" />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => <div key={i} className="h-24 rounded-lg bg-gray-100" />)}
      </div>
      <div className="h-64 rounded-lg bg-gray-100" />
    </div>
  );
}

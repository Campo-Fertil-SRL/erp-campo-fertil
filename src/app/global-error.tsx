"use client";
// Último recurso si falla el diseño general de la aplicación.
export default function ErrorGlobal({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="es">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "flex", minHeight: "100vh", alignItems: "center", justifyContent: "center", margin: 0 }}>
        <div style={{ textAlign: "center", padding: 24 }}>
          <h1 style={{ fontSize: 18 }}>El ERP tuvo un problema inesperado</h1>
          <p style={{ color: "#555", fontSize: 14 }}>No se perdió ningún dato. Probá de nuevo en unos segundos.</p>
          <button onClick={reset} style={{ marginTop: 12, padding: "8px 16px", background: "#2d4505", color: "white", border: 0, borderRadius: 6 }}>Reintentar</button>
        </div>
      </body>
    </html>
  );
}

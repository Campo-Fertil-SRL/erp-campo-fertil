"use client";
/** FB-388: casilla del encabezado que marca o desmarca todas las casillas `name` del mismo formulario. */
export function MarcarTodas({ name }: { name: string }) {
  return (
    <input type="checkbox" aria-label="Marcar todos" title="Marcar todos"
      onChange={(e) => { const f = e.currentTarget.form; f?.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"]`).forEach((c) => { c.checked = e.currentTarget.checked; }); }} />
  );
}

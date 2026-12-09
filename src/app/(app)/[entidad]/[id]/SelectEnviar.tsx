"use client";
// FB-349: lista desplegable que guarda apenas se cambia (envía su formulario).
export function SelectEnviar({ name, valor, opciones, vacio, etiqueta }: { name: string; valor: string; opciones: { valor: string; etiqueta: string }[]; vacio: string; etiqueta: string }) {
  return (
    <select name={name} defaultValue={valor} aria-label={etiqueta} className="input !py-1 text-sm" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
      <option value="">{vacio}</option>
      {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
    </select>
  );
}

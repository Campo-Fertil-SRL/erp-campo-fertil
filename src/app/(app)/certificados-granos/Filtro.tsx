// FB-469: elegir quién certifica, el dueño del grano (depositante), el grano y la campaña.
import Link from "next/link";
import type { Filtro } from "./datos";

export function FiltroCertificado({ f, deps, conocidos, granos, boton, accion }: {
  f: Filtro; deps: { id: number; nombre: string; cuit: string; listo: boolean }[]; conocidos: { cuit: string; nombre: string }[]; granos: { codigo: string; descripcion: string }[]; boton: string; accion: string;
}) {
  const sinDatos = deps.filter((d) => !d.listo);
  return (
    <form action={accion} className="certificados-bloque tarjeta">
      <div className="certificados-grilla">
        <label><span className="etiqueta">Certifica (depositario)</span>
          <select name="rs" defaultValue={f.rs} className="input">{deps.map((d) => <option key={d.id} value={d.id}>{d.nombre} · {d.cuit}</option>)}</select></label>
        <label><span className="etiqueta">Dueño del grano (CUIT del depositante)</span>
          <input name="dep" defaultValue={f.dep} list="certificados-depositantes" inputMode="numeric" className="input" required />
          <datalist id="certificados-depositantes">{conocidos.map((c) => <option key={c.cuit} value={c.cuit}>{c.nombre}</option>)}</datalist></label>
        <label><span className="etiqueta">Grano</span>
          {granos.length ? <select name="grano" defaultValue={f.grano} className="input" required><option value="">Elegí</option>{granos.map((g) => <option key={g.codigo} value={g.codigo}>{g.descripcion}</option>)}</select>
            : <input name="grano" defaultValue={f.grano} inputMode="numeric" className="input" placeholder="Código de ARCA" required />}</label>
        <label><span className="etiqueta">Campaña (ej. 2526)</span><input name="campania" defaultValue={f.campania} inputMode="numeric" maxLength={4} className="input" required /></label>
      </div>
      <div className="certificados-acciones"><button className="btn-secundario">{boton}</button></div>
      {sinDatos.length > 0 && <p className="certificados-ayuda">Falta cargar el N° de ingresos brutos y la actividad de depositario de {sinDatos.map((d) => d.nombre).join(", ")} en <Link className="underline" href="/configuracion/arca">Configuración → ARCA</Link>.</p>}
    </form>
  );
}

// FB-344/345: chofer ↔ fletero ↔ dominio en la orden de carga y en el viaje (se usa en el navegador: sin base de datos).
/** FB-349: cada chofer puede tener el dominio del equipo que maneja. */
export type DatosFleterosCliente = Record<string, { choferes: { nombre: string; cuil: string; dominio?: string }[]; equipos: { dominio: string; acoplado: string }[] }>;
/** Nombres de los campos del formulario. */
export interface CamposFletero { fletero: string; chofer: string; cuil: string; dominio: string; acoplado: string }

const norm = (t: string | undefined) => (t ?? "").trim().replace(/\s+/g, " ").toUpperCase();

/** Fleteros que tienen ese chofer (o ese dominio) cargado. */
export function fleterosCon(datos: DatosFleterosCliente, que: "choferes" | "equipos", texto: string) {
  return Object.entries(datos).filter(([, d]) => (que === "choferes" ? d.choferes.some((c) => norm(c.nombre) === norm(texto)) : d.equipos.some((q) => norm(q.dominio) === norm(texto)))).map(([id]) => id);
}

/**
 * Completa los datos relacionados después de cambiar `k` (sobre `n`, que ya tiene el valor nuevo):
 * - fletero: borra el chofer / dominio que eran de otro fletero y, si tiene uno solo, lo completa;
 * - chofer o dominio de un fletero: completa el fletero (si es de uno solo), el CUIL o el acoplado, y lo que tenga único;
 * - FB-349: el chofer trae el equipo que maneja; el dominio trae su chofer (si lo maneja uno solo y no hay chofer elegido).
 * Un chofer o dominio que no está cargado en ningún fletero se deja como se escribió.
 */
export function completarFletero(n: Record<string, string>, k: string, datos: DatosFleterosCliente, c: CamposFletero) {
  const d = (id: string | undefined) => datos[id ?? ""];
  const tieneChofer = (id: string | undefined, t: string | undefined) => !!d(id)?.choferes.some((x) => norm(x.nombre) === norm(t));
  const tieneDominio = (id: string | undefined, t: string | undefined) => !!d(id)?.equipos.some((x) => norm(x.dominio) === norm(t));
  // FB-358: lo ya cargado no se pisa (un viaje viejo puede haberse hecho con otro dominio): solo se completa lo vacío
  const ponerEquipo = (dom: string) => { if (n[c.dominio]) return; const q = d(n[c.fletero])?.equipos.find((x) => norm(x.dominio) === norm(dom)); if (q) { n[c.dominio] = q.dominio; if (!n[c.acoplado]) n[c.acoplado] = q.acoplado; } };
  const unicos = () => {
    const f = d(n[c.fletero]);
    if (!f) return;
    if (!n[c.chofer] && f.choferes.length === 1) { n[c.chofer] = f.choferes[0].nombre; n[c.cuil] = f.choferes[0].cuil; }
    // El chofer elegido trae su equipo; si no, el que maneja un solo chofer trae a ese chofer
    const ch = f.choferes.find((x) => norm(x.nombre) === norm(n[c.chofer]));
    if (!n[c.dominio] && ch?.dominio) ponerEquipo(ch.dominio);
    if (!n[c.chofer] && n[c.dominio]) { const qs = f.choferes.filter((x) => x.dominio && norm(x.dominio) === norm(n[c.dominio])); if (qs.length === 1) { n[c.chofer] = qs[0].nombre; n[c.cuil] = qs[0].cuil; } }
    if (!n[c.dominio] && f.equipos.length === 1) { n[c.dominio] = f.equipos[0].dominio; n[c.acoplado] = f.equipos[0].acoplado; }
  };
  const limpiarAjenos = () => {
    if (n[c.chofer] && fleterosCon(datos, "choferes", n[c.chofer]).length && !tieneChofer(n[c.fletero], n[c.chofer])) { n[c.chofer] = ""; n[c.cuil] = ""; }
    if (n[c.dominio] && fleterosCon(datos, "equipos", n[c.dominio]).length && !tieneDominio(n[c.fletero], n[c.dominio])) { n[c.dominio] = ""; n[c.acoplado] = ""; }
  };
  if (k === c.fletero) { limpiarAjenos(); unicos(); return n; }
  if (k !== c.chofer && k !== c.dominio) return n;
  // FB-358: cambiar el dominio con el fletero ya elegido no cambia el fletero ni el chofer (solo completa lo vacío)
  if (k === c.dominio && n[c.fletero]) {
    const x = d(n[c.fletero])?.equipos.find((y) => norm(y.dominio) === norm(n[k]));
    if (x?.acoplado && !n[c.acoplado]) n[c.acoplado] = x.acoplado;
    unicos();
    return n;
  }
  const que = k === c.chofer ? "choferes" : "equipos";
  const ids = fleterosCon(datos, que, n[k]);
  const id = ids.includes(n[c.fletero] ?? "") ? n[c.fletero] : ids.length === 1 ? ids[0] : "";
  if (!id) return n;
  if (k === c.chofer) { const x = d(id)!.choferes.find((y) => norm(y.nombre) === norm(n[k])); if (x?.cuil) n[c.cuil] = x.cuil; if (x?.dominio && id === n[c.fletero]) ponerEquipo(x.dominio); }
  else { const x = d(id)!.equipos.find((y) => norm(y.dominio) === norm(n[k])); if (x?.acoplado && !n[c.acoplado]) n[c.acoplado] = x.acoplado; }
  if (id !== n[c.fletero]) {
    n[c.fletero] = id; limpiarAjenos();
    if (k === c.chofer) { const x = d(id)!.choferes.find((y) => norm(y.nombre) === norm(n[k])); if (x?.dominio) ponerEquipo(x.dominio); }
  }
  unicos();
  return n;
}

/** FB-347: elegir un chofer o un equipo de la lista desplegable (valor «idFletero|índice»): pone ese fletero y completa el resto. */
export function elegirDeFletero(prev: Record<string, string>, valor: string, que: "choferes" | "equipos", datos: DatosFleterosCliente, c: CamposFletero) {
  const [id, i] = valor.split("|");
  const d = datos[id], x = d?.[que][Number(i)];
  if (!x) return prev;
  const n = { ...prev, [c.fletero]: id };
  completarFletero(n, c.fletero, datos, c);
  if (que === "choferes") { const ch = x as { nombre: string; cuil: string }; n[c.chofer] = ch.nombre; n[c.cuil] = ch.cuil; completarFletero(n, c.chofer, datos, c); }
  else { const q = x as { dominio: string; acoplado: string }; n[c.dominio] = q.dominio; n[c.acoplado] = q.acoplado; completarFletero(n, c.dominio, datos, c); }
  return n;
}

/** Valor de la lista desplegable que corresponde a lo cargado («idFletero|índice»), o "" si no es uno de la lista. */
export function valorElegido(n: Record<string, string>, que: "choferes" | "equipos", datos: DatosFleterosCliente, c: CamposFletero) {
  const t = norm(n[que === "choferes" ? c.chofer : c.dominio]);
  if (!t) return "";
  for (const [id, d] of Object.entries(datos)) {
    if (n[c.fletero] && id !== n[c.fletero]) continue;
    const i = que === "choferes" ? d.choferes.findIndex((x) => norm(x.nombre) === t) : d.equipos.findIndex((x) => norm(x.dominio) === t);
    if (i >= 0) return `${id}|${i}`;
  }
  return "";
}

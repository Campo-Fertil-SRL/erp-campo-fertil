// FB-344/345: chofer ↔ fletero ↔ dominio en la orden de carga y en el viaje (se usa en el navegador: sin base de datos).
export type DatosFleterosCliente = Record<string, { choferes: { nombre: string; cuil: string }[]; equipos: { dominio: string; acoplado: string }[] }>;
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
 * - chofer o dominio de un fletero: completa el fletero (si es de uno solo), el CUIL o el acoplado, y lo que tenga único.
 * Un chofer o dominio que no está cargado en ningún fletero se deja como se escribió.
 */
export function completarFletero(n: Record<string, string>, k: string, datos: DatosFleterosCliente, c: CamposFletero) {
  const d = (id: string | undefined) => datos[id ?? ""];
  const tieneChofer = (id: string | undefined, t: string | undefined) => !!d(id)?.choferes.some((x) => norm(x.nombre) === norm(t));
  const tieneDominio = (id: string | undefined, t: string | undefined) => !!d(id)?.equipos.some((x) => norm(x.dominio) === norm(t));
  const unicos = () => {
    const f = d(n[c.fletero]);
    if (!f) return;
    if (!n[c.chofer] && f.choferes.length === 1) { n[c.chofer] = f.choferes[0].nombre; n[c.cuil] = f.choferes[0].cuil; }
    if (!n[c.dominio] && f.equipos.length === 1) { n[c.dominio] = f.equipos[0].dominio; n[c.acoplado] = f.equipos[0].acoplado; }
  };
  const limpiarAjenos = () => {
    if (n[c.chofer] && fleterosCon(datos, "choferes", n[c.chofer]).length && !tieneChofer(n[c.fletero], n[c.chofer])) { n[c.chofer] = ""; n[c.cuil] = ""; }
    if (n[c.dominio] && fleterosCon(datos, "equipos", n[c.dominio]).length && !tieneDominio(n[c.fletero], n[c.dominio])) { n[c.dominio] = ""; n[c.acoplado] = ""; }
  };
  if (k === c.fletero) { limpiarAjenos(); unicos(); return n; }
  if (k !== c.chofer && k !== c.dominio) return n;
  const que = k === c.chofer ? "choferes" : "equipos";
  const ids = fleterosCon(datos, que, n[k]);
  const id = ids.includes(n[c.fletero] ?? "") ? n[c.fletero] : ids.length === 1 ? ids[0] : "";
  if (!id) return n;
  if (k === c.chofer) { const x = d(id)!.choferes.find((y) => norm(y.nombre) === norm(n[k])); if (x?.cuil) n[c.cuil] = x.cuil; }
  else { const x = d(id)!.equipos.find((y) => norm(y.dominio) === norm(n[k])); if (x?.acoplado) n[c.acoplado] = x.acoplado; }
  if (id !== n[c.fletero]) { n[c.fletero] = id; limpiarAjenos(); }
  unicos();
  return n;
}

/** Opciones de la lista (datalist): las del fletero elegido o, sin fletero, las de todos (con el nombre del fletero). */
export function opcionesFletero(datos: DatosFleterosCliente, fletero: string | undefined, que: "choferes" | "equipos", nombreFletero: (id: string) => string) {
  const fuentes = fletero && datos[fletero] ? [[fletero, datos[fletero]] as const] : Object.entries(datos);
  return fuentes.flatMap(([id, d]) => que === "choferes"
    ? d.choferes.map((x) => ({ clave: `${id}-${x.nombre}`, valor: x.nombre, detalle: fletero ? (x.cuil ? `CUIL ${x.cuil}` : "") : nombreFletero(id) }))
    : d.equipos.map((x) => ({ clave: `${id}-${x.dominio}`, valor: x.dominio, detalle: [x.acoplado && `+ ${x.acoplado}`, !fletero && nombreFletero(id)].filter(Boolean).join(" · ") })));
}

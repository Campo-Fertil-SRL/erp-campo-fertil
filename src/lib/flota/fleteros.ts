// FB-313: choferes y equipos de cada fletero (se eligen en el viaje y en la orden de carga).
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { cuitValido, formatearCuit, normalizarCuit, normalizarPatente, patenteValida } from "../validaciones";

type R = { ok: true } | { ok: false; error: string };

/** Chofer de un fletero: nombre y apellido en un solo campo y CUIL (no se repite entre choferes propios ni de fleteros). */
export async function agregarChoferFletero(proveedorId: number, x: { nombre?: string; cuil?: string; equipoId?: string }, usuarioId: number): Promise<R> {
  const nombre = (x.nombre ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!nombre) return { ok: false, error: "Escribí el nombre y apellido del chofer" };
  const cuilTxt = (x.cuil ?? "").trim();
  if (cuilTxt && !cuitValido(cuilTxt)) return { ok: false, error: "CUIL inválido (verificá los 11 dígitos)" };
  const cuil = cuilTxt ? normalizarCuit(cuilTxt) : null;
  if (!(await prisma.proveedor.findFirst({ where: { id: proveedorId, esFletero: true } }))) return { ok: false, error: "Fletero inexistente" };
  if (cuil) {
    const variantes = [cuil, formatearCuit(cuil)];
    const otro = await prisma.choferFletero.findFirst({ where: { cuil: { in: variantes }, activo: true }, include: { proveedor: { select: { razonSocial: true } } } });
    if (otro) return { ok: false, error: `Ya hay un chofer con este CUIL: ${otro.nombre} (${otro.proveedor.razonSocial})` };
    const propio = await prisma.chofer.findFirst({ where: { cuil: { in: variantes } } });
    if (propio) return { ok: false, error: `Ya hay un chofer con este CUIL: ${propio.apellido}, ${propio.nombre} (chofer propio)` };
  }
  // FB-349: el equipo que maneja (opcional, del mismo fletero)
  const equipoId = x.equipoId && /^\d+$/.test(x.equipoId) ? Number(x.equipoId) : null;
  if (equipoId && !(await prisma.equipoFletero.findFirst({ where: { id: equipoId, proveedorId, activo: true } }))) return { ok: false, error: "El equipo no es de este fletero" };
  const c = await prisma.choferFletero.create({ data: { proveedorId, nombre, cuil, equipoId } });
  await auditar({ usuarioId, operacion: "CREAR", modulo: "fleteros", registroId: proveedorId, despues: { choferFletero: c } });
  return { ok: true };
}

/** Equipo de un fletero: dominio del camión (obligatorio) y del acoplado. No se repite el camión en el mismo fletero. */
export async function agregarEquipoFletero(proveedorId: number, x: { dominio?: string; acoplado?: string }, usuarioId: number): Promise<R> {
  const dominio = normalizarPatente(x.dominio ?? "").slice(0, 12), acoplado = normalizarPatente(x.acoplado ?? "").slice(0, 12) || null;
  if (!dominio) return { ok: false, error: "Escribí el dominio del camión" };
  if (!patenteValida(dominio)) return { ok: false, error: "Dominio del camión inválido" };
  if (acoplado && !patenteValida(acoplado)) return { ok: false, error: "Dominio del acoplado inválido" };
  if (!(await prisma.proveedor.findFirst({ where: { id: proveedorId, esFletero: true } }))) return { ok: false, error: "Fletero inexistente" };
  if (await prisma.equipoFletero.findFirst({ where: { proveedorId, dominio, activo: true } })) return { ok: false, error: `El camión ${dominio} ya está cargado para este fletero` };
  const e = await prisma.equipoFletero.create({ data: { proveedorId, dominio, acoplado } });
  await auditar({ usuarioId, operacion: "CREAR", modulo: "fleteros", registroId: proveedorId, despues: { equipoFletero: e } });
  return { ok: true };
}

/** FB-349: cambiar el equipo (camión + acoplado) que maneja un chofer del fletero (vacío = ninguno). */
export async function asignarEquipoChoferFletero(choferId: number, equipoTxt: string, usuarioId: number): Promise<R & { proveedorId?: number }> {
  const c = await prisma.choferFletero.findFirst({ where: { id: choferId, activo: true } });
  if (!c) return { ok: false, error: "Chofer inexistente" };
  const equipoId = /^\d+$/.test(equipoTxt) ? Number(equipoTxt) : null;
  if (equipoId && !(await prisma.equipoFletero.findFirst({ where: { id: equipoId, proveedorId: c.proveedorId, activo: true } }))) return { ok: false, error: "El equipo no es de este fletero", proveedorId: c.proveedorId };
  const d = await prisma.choferFletero.update({ where: { id: choferId }, data: { equipoId } });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "fleteros", registroId: c.proveedorId, antes: { choferFletero: c }, despues: { choferFletero: d } });
  return { ok: true, proveedorId: c.proveedorId };
}

export async function quitarDeFletero(tipo: "chofer" | "equipo", id: number, usuarioId: number): Promise<R & { proveedorId?: number }> {
  const r = tipo === "chofer" ? await prisma.choferFletero.update({ where: { id }, data: { activo: false } }) : await prisma.equipoFletero.update({ where: { id }, data: { activo: false } });
  if (tipo === "equipo") await prisma.choferFletero.updateMany({ where: { equipoId: id }, data: { equipoId: null } }); // FB-349
  await auditar({ usuarioId, operacion: "ANULAR", modulo: "fleteros", registroId: r.proveedorId, antes: { [tipo === "chofer" ? "choferFletero" : "equipoFletero"]: r } });
  return { ok: true, proveedorId: r.proveedorId };
}

/** Choferes y equipos activos de cada fletero (para los formularios). */
export async function datosFleteros() {
  const [ch, eq] = await Promise.all([
    prisma.choferFletero.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, include: { equipo: { select: { dominio: true, activo: true } } } }),
    prisma.equipoFletero.findMany({ where: { activo: true }, orderBy: { dominio: "asc" } }),
  ]);
  const m: Record<string, { choferes: { nombre: string; cuil: string; dominio: string }[]; equipos: { dominio: string; acoplado: string }[] }> = {};
  const de = (id: number) => (m[String(id)] ??= { choferes: [], equipos: [] });
  for (const c of ch) de(c.proveedorId).choferes.push({ nombre: c.nombre, cuil: c.cuil ?? "", dominio: c.equipo?.activo ? c.equipo.dominio : "" }); // FB-349
  for (const e of eq) de(e.proveedorId).equipos.push({ dominio: e.dominio, acoplado: e.acoplado ?? "" });
  return m;
}
export type DatosFleteros = Awaited<ReturnType<typeof datosFleteros>>;

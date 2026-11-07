import Link from "next/link";
import { prisma } from "@/lib/db";
import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { FormMover } from "./FormMover";

export const metadata = { title: "Pasar lotes a otro campo" };

/** FB-162: corregir a qué campo pertenece cada lote (por ejemplo, después de importarlos). */
export default async function PasarLotes({ searchParams }: { searchParams: Promise<{ campo?: string; q?: string }> }) {
  await requerirPermisoPagina("lotes.editar");
  const sp = await searchParams;
  const campoId = /^\d+$/.test(sp.campo ?? "") ? Number(sp.campo) : null;
  const q = sp.q?.trim() ?? "";
  const [campos, lotes] = await Promise.all([
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.lote.findMany({
      where: { activo: true, ...(campoId ? { campoId } : {}), ...(q ? { OR: [{ nombre: { contains: q, mode: "insensitive" } }, { observaciones: { contains: q, mode: "insensitive" } }] } : {}) },
      orderBy: [{ campo: { nombre: "asc" } }, { nombre: "asc" }],
      select: { id: true, nombre: true, superficie: true, observaciones: true, campo: { select: { nombre: true } }, _count: { select: { siembras: true, usosGanaderos: true } } },
    }),
  ]);
  return (
    <>
      <Encabezado titulo="Pasar lotes a otro campo" subtitulo="Tildá los lotes y elegí a qué campo corresponden. Sus cultivos, labores, ganadería, viajes e ingresos a planta van con el lote." volver="/lotes">
        <Link href="/importar/lotes-sin-campania" className="btn-secundario">Importar lotes</Link>
      </Encabezado>
      <form className="tarjeta mb-3 flex flex-wrap items-end gap-3 p-4">
        <label className="block"><span className="etiqueta">Campo actual</span>
          <select name="campo" defaultValue={campoId ?? ""} className="input w-64"><option value="">Todos</option>{campos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
        </label>
        <label className="block"><span className="etiqueta">Buscar lote u observación</span><input name="q" defaultValue={q} className="input w-64" placeholder="Ej. nombre de la planilla" /></label>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <FormMover campos={campos} lotes={lotes.map((l) => ({ id: l.id, nombre: l.nombre, campo: l.campo.nombre, superficie: l.superficie?.toString() ?? null, usos: l._count.siembras + l._count.usosGanaderos, nota: l.observaciones }))} />
    </>
  );
}

import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { FormGastoAgricola } from "../FormGastoAgricola";

export const metadata = { title: "Nuevo gasto agrícola" };

export default async function NuevoGasto() {
  await requerirPermisoPagina("gastos_agricolas.crear");
  const [campanias, campos, categorias, proveedores] = await Promise.all([
    prisma.campania.findMany({ where: { activo: true }, orderBy: { nombre: "desc" } }),
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.categoriaGasto.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }),
  ]);
  const o = (valor: number, etiqueta: string) => ({ valor: String(valor), etiqueta });
  const enCurso = campanias.find((c) => c.estado === "EN_CURSO") ?? campanias[0];
  return (
    <>
      <Encabezado titulo="Nuevo gasto agrícola" subtitulo="Se carga una sola vez y se distribuye entre las siembras" volver="/gastos-agricolas" />
      <FormGastoAgricola campanias={campanias.map((c) => o(c.id, c.nombre))} campos={campos.map((c) => o(c.id, c.nombre))} categorias={categorias.map((c) => o(c.id, c.nombre))} proveedores={proveedores.map((p) => o(p.id, p.razonSocial))} campaniaInicial={enCurso ? String(enCurso.id) : ""} />
    </>
  );
}

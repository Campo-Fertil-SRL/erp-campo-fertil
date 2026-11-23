import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { FormGastoAgricola } from "../FormGastoAgricola";
import { razonesSociales } from "@/lib/razonesSociales";
import { ciclosDisponibles } from "@/lib/agro/arrendamiento";
import { cicloActual } from "@/lib/agro/importarCampos";

export const metadata = { title: "Nuevo gasto agrícola" };

export default async function NuevoGasto() {
  await requerirPermisoPagina("gastos_agricolas.crear");
  const [campanias, campos, categorias, proveedores, divisas] = await Promise.all([
    Promise.resolve(null),
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.categoriaGasto.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }),
    // FB-274: dólar divisa venta de los últimos dos años (para proponer la cotización del día)
    prisma.cotizacion.findMany({ where: { tipo: "DOLAR_DIVISA", fecha: { gte: new Date(Date.now() - 730 * 86400000) } }, orderBy: { fecha: "asc" }, select: { fecha: true, valor: true } }),
  ]);
  const o = (valor: number, etiqueta: string) => ({ valor: String(valor), etiqueta });
  const rss = await razonesSociales();
  // FB-275: la campaña es el ciclo (ej. 2026/2027)
  const ciclos = [...new Set([cicloActual(), ...(await ciclosDisponibles())])].sort().reverse();
  return (
    <>
      <Encabezado titulo="Nuevo gasto agrícola" subtitulo="Se carga una sola vez y se distribuye entre las siembras" volver="/gastos-agricolas" />
      <FormGastoAgricola campanias={ciclos.map((c) => ({ valor: c, etiqueta: c }))} campos={campos.map((c) => o(c.id, c.nombre))} categorias={categorias.map((c) => o(c.id, c.nombre))} proveedores={proveedores.map((p) => o(p.id, p.razonSocial))} campaniaInicial={ciclos.includes(cicloActual()) ? cicloActual() : ciclos[0] ?? ""} razones={rss.lista.length > 1 ? [...rss.lista].sort((a, b) => Number(b.id === rss.predeterminada) - Number(a.id === rss.predeterminada)).map((r) => o(r.id, r.nombre)) : []} divisas={divisas.map((x) => ({ fecha: x.fecha.toISOString().slice(0, 10), valor: x.valor.toString() }))} />
    </>
  );
}

import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { MEDIOS, numeroOrdenPago, type Medio } from "@/lib/finanzas/calculos";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Pagos" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "numero", titulo: "Orden de pago", fija: true }, { clave: "fecha", titulo: "Fecha" }, { clave: "proveedor", titulo: "Proveedor" }, { clave: "medios", titulo: "Medios" },
  { clave: "importe", titulo: "Importe", numerica: true }, { clave: "aCuenta", titulo: "A cuenta", numerica: true }, { clave: "observaciones", titulo: "Observaciones", oculta: true }, { clave: "estado", titulo: "Estado" },
];

export default async function Pagos({ searchParams }: { searchParams: Promise<{ proveedor?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("pagos.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "pagos", await searchParams, { proveedor: ["proveedor"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "pagos", sp, "/pagos");
  const [pagos, proveedores] = await Promise.all([
    prisma.pago.findMany({ where: sp.proveedor ? { proveedorId: Number(sp.proveedor) } : {}, include: { proveedor: true, medios: true, imputaciones: { select: { importe: true } } }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 300 }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
  ]);
  return (
    <>
      <Encabezado titulo="Pagos a proveedores" subtitulo="Órdenes de pago: medios e imputación a facturas">
        {tienePermiso(u, "pagos.crear") && <Link href="/pagos/nueva" className="btn-primario">+ Nuevo pago</Link>}
      </Encabezado>
      <BarraFiltros pantalla="pagos" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-3"
        ocultos={<>{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        filtros={[
          { clave: "proveedor", etiqueta: "Proveedor", nodo: <><select name="proveedor" defaultValue={sp.proveedor ?? ""} className="input w-auto"><option value="">Todos los proveedores</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}</select></> },
        ]} />
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay pagos.</Vacio>}
        filas={pagos.map((p) => {
          const aCuenta = Number(p.importe) - p.imputaciones.reduce((t, i) => t + Number(i.importe), 0);
          const medios = [...new Set(p.medios.map((m) => MEDIOS[m.medio as Medio] ?? m.medio))].join(", ");
          return {
            id: p.id, clase: p.anulado ? "text-gray-500 line-through" : undefined,
            celdas: {
              numero: cel(<Link className="font-medium text-marca-700 hover:underline" href={`/pagos/${p.id}`}>{numeroOrdenPago(p.numero)}</Link>, p.numero),
              fecha: cel(<span className="whitespace-nowrap">{fecha(p.fecha)}</span>, p.fecha),
              proveedor: cel(p.proveedor.razonSocial),
              medios: cel(<span className="text-xs">{medios}</span>, medios),
              importe: cel(pesos(p.importe), p.importe),
              aCuenta: cel(aCuenta > 0.004 ? pesos(aCuenta) : "—", aCuenta > 0.004 ? aCuenta : null),
              observaciones: cel(p.observaciones ?? "—", p.observaciones),
              estado: cel(p.anulado ? <Insignia color="red">Anulado</Insignia> : "", p.anulado ? 0 : 1),
            },
          };
        })}
      />
    </>
  );
}

import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { MEDIOS, numeroRecibo, type Medio } from "@/lib/finanzas/calculos";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Cobranzas" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "numero", titulo: "Recibo", fija: true }, { clave: "fecha", titulo: "Fecha" }, { clave: "cliente", titulo: "Cliente" }, { clave: "medios", titulo: "Medios" },
  { clave: "importe", titulo: "Importe", numerica: true }, { clave: "aCuenta", titulo: "A cuenta", numerica: true }, { clave: "observaciones", titulo: "Observaciones", oculta: true }, { clave: "estado", titulo: "Estado" },
];

export default async function Cobranzas({ searchParams }: { searchParams: Promise<{ cliente?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("cobranzas.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "cobranzas", await searchParams, { cliente: ["cliente"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "cobranzas", sp, "/cobranzas");
  const [cobs, clientes] = await Promise.all([
    prisma.cobranza.findMany({ where: sp.cliente ? { clienteId: Number(sp.cliente) } : {}, include: { cliente: true, medios: true, imputaciones: { select: { importe: true } } }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 300 }),
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
  ]);
  return (
    <>
      <Encabezado titulo="Cobranzas" subtitulo="Recibos de clientes: medios de pago e imputación a facturas">
        {tienePermiso(u, "cobranzas.crear") && <Link href="/cobranzas/nueva" className="btn-primario">+ Nueva cobranza</Link>}
      </Encabezado>
      <BarraFiltros pantalla="cobranzas" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-3"
        ocultos={<>{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        filtros={[
          { clave: "cliente", etiqueta: "Cliente", nodo: <><select name="cliente" defaultValue={sp.cliente ?? ""} className="input w-auto"><option value="">Todos los clientes</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select></> },
        ]} />
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay cobranzas.</Vacio>}
        filas={cobs.map((c) => {
          const aCuenta = Number(c.importe) - c.imputaciones.reduce((t, i) => t + Number(i.importe), 0);
          const medios = [...new Set(c.medios.map((m) => MEDIOS[m.medio as Medio] ?? m.medio))].join(", ");
          return {
            id: c.id, clase: c.anulada ? "text-gray-500 line-through" : undefined,
            celdas: {
              numero: cel(<Link className="font-medium text-marca-700 hover:underline" href={`/cobranzas/${c.id}`}>{numeroRecibo(c.numero)}</Link>, c.numero),
              fecha: cel(<span className="whitespace-nowrap">{fecha(c.fecha)}</span>, c.fecha),
              cliente: cel(c.cliente.razonSocial),
              medios: cel(<span className="text-xs">{medios}</span>, medios),
              importe: cel(pesos(c.importe), c.importe),
              aCuenta: cel(aCuenta > 0.004 ? pesos(aCuenta) : "—", aCuenta > 0.004 ? aCuenta : null),
              observaciones: cel(c.observaciones ?? "—", c.observaciones),
              estado: cel(c.anulada ? <Insignia color="red">Anulada</Insignia> : "", c.anulada ? 0 : 1),
            },
          };
        })}
      />
    </>
  );
}

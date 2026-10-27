import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { numeroComprobante } from "@/lib/talonarios";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Órdenes de pago a choferes" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "numero", titulo: "N°", fija: true }, { clave: "fecha", titulo: "Fecha" }, { clave: "chofer", titulo: "Chofer" }, { clave: "medio", titulo: "Medio" },
  { clave: "incluye", titulo: "Incluye" }, { clave: "observaciones", titulo: "Observaciones", oculta: true }, { clave: "total", titulo: "Total", numerica: true }, { clave: "pdf", titulo: "PDF" },
];

export default async function PagosChoferes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("pagos_choferes.ver");
  const sp = await searchParams;
  const vistas = await vistasPantalla(u, "pagos-choferes", sp, "/pagos-choferes");
  const pagos = await prisma.pagoChofer.findMany({ include: { chofer: true, items: true }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 300 });
  return (
    <>
      <Encabezado titulo="Órdenes de pago a choferes" volver="/cuenta-corriente-choferes" subtitulo="Se generan desde la cuenta corriente de cada chofer">
        <Link className="btn-primario" href="/cuenta-corriente-choferes">Pagar a un chofer</Link>
      </Encabezado>
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay órdenes de pago a choferes.</Vacio>}
        filas={pagos.map((p) => {
          const incluye = ["LIQUIDACION", "AJUSTE", "ADELANTO", "A_CUENTA", "PENDIENTE"].map((t) => { const n = p.items.filter((i) => i.tipo === t).length; return n ? `${n} ${{ LIQUIDACION: "liquidación(es)", AJUSTE: "ajuste(s)", ADELANTO: "adelanto(s)", A_CUENTA: "pago de más", PENDIENTE: "pendiente para el próximo pago" }[t]}` : null; }).filter(Boolean).join(" · ");
          return {
            id: p.id, clase: p.anulado ? "opacity-50" : undefined,
            celdas: {
              numero: cel(<Link className="whitespace-nowrap font-medium text-marca-700 hover:underline" href={`/pagos-choferes/${p.id}`}>{numeroComprobante("PAGO_CHOFER", p.numero)}</Link>, p.numero),
              fecha: cel(fecha(p.fecha), p.fecha), chofer: cel(`${p.chofer.apellido}, ${p.chofer.nombre}`), medio: cel(p.medio),
              incluye: cel(<span className="text-xs">{incluye}</span>, incluye), observaciones: cel(p.observaciones ?? "—", p.observaciones),
              total: cel(<span className="font-medium">{pesos(p.total)}</span>, p.total),
              pdf: cel(p.anulado ? <Insignia color="red">Anulada</Insignia> : <a className="text-xs text-marca-700 hover:underline" href={`/api/pagos-choferes/${p.id}/pdf`} target="_blank">PDF</a>, p.anulado ? 0 : 1),
            },
          };
        })}
      />
    </>
  );
}

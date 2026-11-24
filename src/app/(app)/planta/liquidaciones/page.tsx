import Link from "next/link";
import { Decimal } from "decimal.js";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Encabezado, Kpi, Vacio } from "@/components/ui";
import { fecha, pesosEnteros } from "@/lib/formato";
import { cargarTabla } from "@/lib/cotizaciones";
import { CONCEPTOS_GASTO_COMPRADOR } from "@/lib/planta/contratos";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";
import { irALiquidarAccion } from "../contratos/acciones";

const COLUMNAS: ColumnaTV[] = [
  { clave: "fecha", titulo: "Fecha", fija: true }, { clave: "numero", titulo: "N° liquidación" }, { clave: "contrato", titulo: "Contrato" },
  { clave: "comprador", titulo: "Comprador" }, { clave: "cereal", titulo: "Cereal" },
  { clave: "toneladas", titulo: "t liquidadas", numerica: true }, { clave: "precio", titulo: "Precio/t", numerica: true }, { clave: "bruto", titulo: "Bruto ($)", numerica: true }, // FB-280
  ...CONCEPTOS_GASTO_COMPRADOR.map(([k, n]): ColumnaTV => ({ clave: k, titulo: n, numerica: true })),
  { clave: "total", titulo: "Total ($)", numerica: true }, { clave: "observaciones", titulo: "Observaciones", oculta: true }, { clave: "estado", titulo: "Estado", oculta: true },
];

export const metadata = { title: "Planta · Liquidaciones del comprador" };

/** FB-265: todas las liquidaciones del comprador (gastos que cobra: secada, zarandeo, comisiones…) de todos los contratos. */
export default async function LiquidacionesComprador({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const f = await prepararFiltros(u.id, "planta-liquidaciones", await searchParams, { fecha: ["desde", "hasta"], cereal: ["cereal"], comprador: ["comprador"], anuladas: ["anuladas"] });
  const sp = f.sp;
  const vistas = await vistasPantalla(u, "planta-liquidaciones", sp, "/planta/liquidaciones");
  const ve = (k: string) => f.elegidos.includes(k);
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(sp.desde ?? "") ? sp.desde : null;
  const hasta = /^\d{4}-\d{2}-\d{2}$/.test(sp.hasta ?? "") ? sp.hasta : null;
  const where = {
    ...(ve("fecha") && (desde || hasta) ? { fecha: { ...(desde ? { gte: new Date(`${desde}T00:00:00Z`) } : {}), ...(hasta ? { lte: new Date(`${hasta}T00:00:00Z`) } : {}) } } : {}),
    ...(sp.anuladas === "1" ? {} : { anulada: false }),
    contrato: { ...(sp.cereal && /^\d+$/.test(sp.cereal) ? { productoId: Number(sp.cereal) } : {}), ...(sp.comprador && /^\d+$/.test(sp.comprador) ? { compradorId: Number(sp.comprador) } : {}) },
  };
  const [ls, cereales, compradores, contratos, tabla] = await Promise.all([
    prisma.liquidacionContrato.findMany({ where, include: { gastos: true, contrato: { include: { comprador: { select: { razonSocial: true } }, producto: { select: { nombre: true } } } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 1000 }),
    prisma.productoCarga.findMany({ where: { activo: true, esCereal: true }, orderBy: { nombre: "asc" } }),
    prisma.cliente.findMany({ where: { contratosCereal: { some: {} } }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.contratoCereal.findMany({ where: { anulado: false }, orderBy: [{ fecha: "desc" }], include: { comprador: { select: { razonSocial: true } }, producto: { select: { nombre: true } } } }),
    cargarTabla(["DOLAR"]),
  ]);
  // Cada gasto en pesos (los de dólares, con el dólar de la fecha de la liquidación)
  const filas = ls.map((l) => {
    const dol = tabla.al("DOLAR", l.fecha)?.valor ?? null;
    const por: Record<string, { ars: Decimal | null; txt: string }> = {};
    let total: Decimal | null = new Decimal(0);
    for (const g of l.gastos) {
      const ars = g.moneda === "ARS" ? new Decimal(g.importe.toString()) : dol ? new Decimal(g.importe.toString()).mul(dol) : null;
      const prev = por[g.concepto]?.ars ?? new Decimal(0);
      por[g.concepto] = { ars: ars === null || por[g.concepto]?.ars === null ? null : prev.add(ars), txt: g.moneda === "USD" ? `US$ ${Number(g.importe).toLocaleString("es-AR")}${g.detalle ? ` · ${g.detalle}` : ""}` : g.detalle ?? "" };
      total = ars === null || total === null ? null : total.add(ars);
    }
    return { l, por, total };
  });
  const validas = filas.filter((x) => !x.l.anulada);
  const sumaDe = (k: string) => validas.reduce((a, x) => a.add(x.por[k]?.ars ?? 0), new Decimal(0));
  const totalGral = validas.reduce((a, x) => a.add(x.total ?? 0), new Decimal(0));
  const faltaDolar = validas.some((x) => x.total === null);
  return (
    <>
      <Encabezado titulo="Planta · Liquidaciones del comprador" subtitulo="Lo que liquida el comprador por el cereal (toneladas y precio) y los gastos que cobra (secada, zarandeo, comisiones, laboratorio, flete…). Se cargan desde la ficha del contrato.">
        <Link href="/planta/contratos" className="btn-secundario">Contratos de venta</Link>
      </Encabezado>
      {tienePermiso(u, "planta.editar") && contratos.length > 0 && (
        <form action={irALiquidarAccion} className="tarjeta mb-4 flex flex-wrap items-end gap-2 p-3">
          <label className="flex flex-col"><span className="text-xs text-gray-500">Cargar una liquidación del contrato</span>
            <select name="contratoId" required className="input w-auto min-w-72"><option value="">Elegí el contrato…</option>{contratos.map((c) => <option key={c.id} value={c.id}>{c.numero} · {c.comprador.razonSocial} · {c.producto.nombre}</option>)}</select>
          </label>
          <button className="btn-primario">+ Cargar liquidación</button>
        </form>
      )}
      <div className="tarjeta mb-4 p-3">
        <BarraFiltros pantalla="planta-liquidaciones" elegidos={f.elegidos} porDefecto={f.porDefecto} className="" filtros={[
          { clave: "fecha", etiqueta: "Fecha (desde / hasta)", nodo: <span className="flex gap-1"><input type="date" name="desde" defaultValue={desde ?? ""} className="input w-auto" title="Desde" /><input type="date" name="hasta" defaultValue={hasta ?? ""} className="input w-auto" title="Hasta" /></span> },
          { clave: "cereal", etiqueta: "Cereal", nodo: <select name="cereal" defaultValue={sp.cereal ?? ""} className="input w-auto"><option value="">Todos</option>{cereales.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select> },
          { clave: "comprador", etiqueta: "Comprador", nodo: <select name="comprador" defaultValue={sp.comprador ?? ""} className="input w-56"><option value="">Todos</option>{compradores.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select> },
          { clave: "anuladas", etiqueta: "Ver anuladas", nodo: <label className="flex items-center gap-1 py-2 text-sm"><input type="checkbox" name="anuladas" value="1" defaultChecked={sp.anuladas === "1"} /> Ver anuladas</label> },
        ]} />
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi titulo="Liquidaciones" valor={validas.length} />
        <Kpi titulo="Total de gastos del comprador" valor={pesosEnteros(totalGral)} detalle={faltaDolar ? "Falta el dólar de alguna fecha: esas no suman" : "Los de dólares, con el dólar de la fecha de cada liquidación"} />
        <Kpi titulo="Mayor gasto" valor={(() => { const m = CONCEPTOS_GASTO_COMPRADOR.map(([k, n]) => ({ n, v: sumaDe(k) })).sort((a, b) => b.v.cmp(a.v))[0]; return m && m.v.gt(0) ? `${m.n}` : "—"; })()} detalle={(() => { const m = CONCEPTOS_GASTO_COMPRADOR.map(([k]) => sumaDe(k)).sort((a, b) => b.cmp(a))[0]; return m?.gt(0) ? pesosEnteros(m) : undefined; })()} />
      </div>
      <TablaVistas
        datos={vistas}
        tildar
        columnas={COLUMNAS}
        vacio={<div className="p-4"><Vacio>No hay liquidaciones del comprador{Object.keys(sp).length ? " con esos filtros" : " cargadas todavía"}.</Vacio></div>}
        totales={validas.length ? { fecha: `Total (${validas.length})`, toneladas: validas.reduce((a, x) => a + Number(x.l.toneladas ?? 0), 0).toLocaleString("es-AR", { maximumFractionDigits: 3 }), bruto: pesosEnteros(validas.reduce((a, x) => a + Number(x.l.importeBruto ?? 0), 0)), ...Object.fromEntries(CONCEPTOS_GASTO_COMPRADOR.map(([k]) => [k, sumaDe(k).gt(0) ? pesosEnteros(sumaDe(k)) : "—"])), total: pesosEnteros(totalGral) } : undefined}
        filas={filas.map(({ l, por, total }) => ({
          id: l.id, clase: l.anulada ? "opacity-50 line-through" : undefined,
          celdas: {
            fecha: cel(<span className="whitespace-nowrap">{fecha(l.fecha)}</span>, l.fecha),
            numero: cel(l.numero ?? "—", l.numero),
            contrato: cel(<Link className="text-marca-700 hover:underline" href={`/planta/contratos/${l.contratoId}#liquidaciones`}>{l.contrato.numero}</Link>, l.contrato.numero),
            comprador: cel(l.contrato.comprador.razonSocial), cereal: cel(l.contrato.producto.nombre),
            toneladas: l.toneladas ? cel(Number(l.toneladas).toLocaleString("es-AR", { maximumFractionDigits: 3 }), Number(l.toneladas)) : cel("—", null),
            precio: l.precioTn ? cel(`${l.monedaPrecio === "USD" ? "US$" : "$"} ${Number(l.precioTn).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`, Number(l.precioTn)) : cel("—", null),
            bruto: l.importeBruto ? cel(pesosEnteros(l.importeBruto), Number(l.importeBruto)) : cel("—", null),
            ...Object.fromEntries(CONCEPTOS_GASTO_COMPRADOR.map(([k]) => {
              const x = por[k];
              return [k, !x ? cel("—", null) : x.ars === null ? cel(<span title={x.txt} className="text-amber-700">falta dólar</span>, null) : cel(<span title={x.txt || undefined}>{pesosEnteros(x.ars)}</span>, x.ars.toNumber())];
            })),
            total: total === null ? cel(<span className="text-amber-700">falta dólar</span>, null) : cel(<span className="font-medium">{pesosEnteros(total)}</span>, total.toNumber()),
            observaciones: cel(l.observaciones ?? "", l.observaciones),
            estado: cel(l.anulada ? `Anulada${l.motivoAnulacion ? `: ${l.motivoAnulacion}` : ""}` : "Vigente"),
          },
        }))}
      />
    </>
  );
}

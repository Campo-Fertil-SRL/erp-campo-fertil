import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { alertasTransporte } from "@/lib/viajes/consultas";
import { circuito, numeroViaje, resultadoViaje } from "@/lib/viajes/calculos";
import { fecha, num, pesos } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";

export const metadata = { title: "Retornos" };

export default async function Retornos() {
  await requerirPermisoPagina("viajes.ver");
  const alertas = await alertasTransporte();
  const idas = await prisma.viaje.findMany({
    where: { viajeIdaId: null, retornoEstado: { in: ["CONFIRMADO", "VACIO"] }, estado: { not: "CANCELADO" }, fecha: { gte: new Date(Date.now() - 90 * 86400000) } },
    include: { gastos: true, camion: true, destino: true, viajeRetorno: { include: { gastos: true, destino: true } } },
    orderBy: { fecha: "desc" },
    take: 100,
  });
  const circuitos = idas.map((v) => {
    const ri = resultadoViaje(v, v.gastos);
    const vuelta = v.viajeRetorno ? (() => { const r = resultadoViaje(v.viajeRetorno!, v.viajeRetorno!.gastos); return { ...v.viajeRetorno!, ingreso: r.ingreso, costo: r.costoTotal }; })() : null;
    return { v, c: circuito({ ...v, ingreso: ri.ingreso, costo: ri.costoTotal }, vuelta, v.kmVaciosRegreso ?? 0) };
  });
  const vacios = idas.filter((v) => v.retornoEstado === "VACIO");
  return (
    <>
      <Encabezado titulo="Retornos" subtitulo="Camiones fuera de zona sin vuelta asignada y resultado de cada circuito ida + vuelta (últimos 90 días)" />
      <section className="tarjeta mb-5 p-4">
        <h2 className="mb-2 text-sm font-semibold">Camiones fuera de zona sin retorno ({alertas.sinRetorno.length})</h2>
        {alertas.sinRetorno.length === 0 ? <p className="text-sm text-gray-500">Ninguno ✔</p> : (
          <ul className="space-y-1 text-sm">{alertas.sinRetorno.map((a) => <li key={a.id}><Insignia color="amber">!</Insignia> <Link className="hover:underline" href={`/viajes/${a.id}`}>{a.texto}</Link></li>)}</ul>
        )}
      </section>
      <section className="tarjeta overflow-x-auto">
        <h2 className="px-4 pt-4 text-sm font-semibold">Circuitos ({circuitos.length}) · regresos vacíos: {vacios.length}</h2>
        {circuitos.length === 0 ? <Vacio>Todavía no hay circuitos con retorno cargado.</Vacio> : (
          <table className="tabla mt-2">
            <thead><tr><th>Ida</th><th>Fecha</th><th>Camión</th><th>Destino</th><th>Vuelta</th><th className="text-right">Km tot.</th><th className="text-right">Cargados</th><th className="text-right">Vacíos</th><th className="text-right">% prod.</th><th className="text-right">Ingresos</th><th className="text-right">Margen</th></tr></thead>
            <tbody>
              {circuitos.map(({ v, c }) => (
                <tr key={v.id}>
                  <td><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link></td>
                  <td>{fecha(v.fecha)}</td><td>{v.camion?.interno ?? "—"}</td><td>{v.destino.nombre}</td>
                  <td>{v.viajeRetorno ? <Link className="text-marca-700 hover:underline" href={`/viajes/${v.viajeRetorno.id}`}>{numeroViaje(v.viajeRetorno.numero)} → {v.viajeRetorno.destino.nombre}</Link> : <Insignia color="orange">Vacío</Insignia>}</td>
                  <td className="text-right">{num(c.kmTotales)}</td><td className="text-right">{num(c.kmCargados)}</td><td className="text-right">{num(c.kmVacios)}</td>
                  <td className="text-right">{c.porcentajeProductivo === null ? "—" : `${num(c.porcentajeProductivo)} %`}</td>
                  <td className="text-right">{pesos(c.ingresoIda.add(c.ingresoVuelta))}</td>
                  <td className={`text-right ${c.margen.isNegative() ? "text-red-700" : ""}`}>{pesos(c.margen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {alertas.excesivos.length > 0 && (
        <section className="tarjeta mt-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Recorridos excepcionalmente largos</h2>
          <ul className="space-y-1 text-sm">{alertas.excesivos.map((a) => <li key={a.id}><Insignia color="orange">!</Insignia> <Link className="hover:underline" href={`/viajes/${a.id}`}>{a.texto}</Link></li>)}</ul>
        </section>
      )}
    </>
  );
}

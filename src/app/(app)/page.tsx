import Link from "next/link";
import { redirect } from "next/navigation";
import { requerirUsuario, tienePermiso } from "@/lib/auth";
import { alertasTransporte, parametroNumero } from "@/lib/viajes/consultas";
import { ESTADOS_ACTIVOS } from "@/lib/viajes/calculos";
import { resultadosCampania } from "@/lib/agro/resultados";
import { prisma } from "@/lib/db";
import { num, fecha, diasHasta, pesos } from "@/lib/formato";
import { alertaVencimiento } from "@/lib/entidades/presentacion";
import { CATEGORIA_A_SLUG } from "@/lib/flota/estados";
import { vencimientos } from "@/lib/flota/vencimientos";
import { consumosPorEquipo } from "@/lib/flota/consultas";
import { COLOR_NIVEL } from "@/lib/flota/calculos";
import { fichasIncompletas } from "@/lib/flota/ficha";
import { reposicion } from "@/lib/compras/ordenes";
import { pendientesVenta } from "@/lib/finanzas/ventas";
import { pendientesCompra } from "@/lib/finanzas/proveedores";
import { saldosCuentas } from "@/lib/finanzas/tesoreria";
import { nombreComprobante } from "@/lib/finanzas/calculos";
import { estadoResultados } from "@/lib/costos/rentabilidad";
import { numeroOrden } from "@/lib/compras/calculos";
import { Encabezado, Insignia, Kpi } from "@/components/ui";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const u = await requerirUsuario();
  if (!tienePermiso(u, "dashboard.ver")) redirect(tienePermiso(u, "chofer_app.ver") ? "/chofer" : "/sin-acceso");
  const diasAlerta = await parametroNumero("DIAS_PARADO_ALERTA", 2);
  const inicioMes = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const campaniaCerrada = await prisma.campania.findFirst({ where: { activo: true, siembras: { some: { cosechas: { some: { activo: true } } } } }, orderBy: { nombre: "desc" } });
  const agro = campaniaCerrada ? await resultadosCampania(campaniaCerrada.id) : [];
  const agroTn = agro.reduce((a, r) => a + Number(r.toneladas), 0);
  const agroHa = agro.reduce((a, r) => a + Number(r.hectareasBase), 0);
  const agroMargen = agro.reduce((a, r) => a + Number(r.resultado.margen), 0);
  const agroCosto = agro.reduce((a, r) => a + Number(r.resultado.costoTotal), 0);
  // Etapa 6: qué comprar (stock + lo ya pedido por debajo del mínimo) y órdenes de compra pendientes
  const hoyUtc = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const [aComprar, insumosVencen, ocPorEstado, ocComprometido, ocAtrasadas] = await Promise.all([
    reposicion(),
    prisma.movimientoStock.findMany({ where: { tipo: "INGRESO", vencimiento: { not: null, lte: new Date(Date.now() + 30 * 86400000) } }, include: { articulo: true }, take: 10 }),
    prisma.ordenCompra.groupBy({ by: ["estado"], _count: true }),
    prisma.ordenCompra.aggregate({ where: { estado: { in: ["APROBADA", "EMITIDA", "PARCIAL"] } }, _sum: { total: true } }),
    prisma.ordenCompra.findMany({ where: { estado: { in: ["EMITIDA", "PARCIAL"] }, fechaEntrega: { lt: hoyUtc } }, include: { proveedor: true }, orderBy: { fechaEntrega: "asc" }, take: 10 }),
  ]);
  // Etapa 7: cobrar, pagar y disponible
  const [porCobrar, porPagar, cajas] = await Promise.all([pendientesVenta({}), pendientesCompra({}), saldosCuentas()]);
  const suma = (xs: { pendiente: { toString(): string } }[]) => xs.reduce((t, x) => t + Number(x.pendiente.toString()), 0);
  const vencidasCobrar = porCobrar.filter((p) => p.pendiente.gt(0) && p.comprobante.vencimiento && p.comprobante.vencimiento < hoyUtc);
  const en7 = new Date(hoyUtc.getTime() + 7 * 86400000);
  const pagarPronto = porPagar.filter((p) => p.pendiente.gt(0) && p.comprobante.vencimiento && p.comprobante.vencimiento <= en7);
  const disponible = cajas.reduce((t, c) => t + Number(c.saldo), 0);
  // Etapa 8: resultado del mes (solo para quien puede ver rentabilidad)
  const er = tienePermiso(u, "rentabilidad.ver") ? await estadoResultados(inicioMes, hoyUtc) : null;
  const camionesOrden = er ? er.transporte.camiones.filter((c) => c.viajes > 0) : [];
  const ocs = (e: string) => ocPorEstado.find((x) => x.estado === e)?._count ?? 0;
  const sinLiquidar = await prisma.viaje.groupBy({ by: ["choferId"], where: { estado: "FINALIZADO", tipoTransporte: "PROPIO", liquidacionId: null, choferId: { not: null } }, _count: true });
  const choferesNom = await prisma.chofer.findMany({ where: { id: { in: sinLiquidar.map((x) => x.choferId!) } } });
  const [unidades, descargados] = await Promise.all([
    prisma.unidad.count({ where: { activo: true } }),
    prisma.viaje.aggregate({ where: { fecha: { gte: inicioMes }, estado: { not: "CANCELADO" }, toneladas: { not: null }, toneladasDestino: { not: null } }, _sum: { toneladas: true, toneladasDestino: true } }),
  ]);
  const difMes = descargados._sum.toneladas && descargados._sum.toneladasDestino ? Number(descargados._sum.toneladasDestino) - Number(descargados._sum.toneladas) : null;
  const [transporte, viajesActivos, viajesMes] = await Promise.all([
    alertasTransporte(),
    prisma.viaje.count({ where: { estado: { in: ESTADOS_ACTIVOS } } }),
    prisma.viaje.aggregate({ where: { fecha: { gte: inicioMes }, estado: { not: "CANCELADO" } }, _count: true, _sum: { importe: true, toneladas: true } }),
  ]);
  const en30 = new Date(Date.now() + 30 * 86400000);
  const [campos, lotes, campaniaActual, porEstado, choferes, clientes, proveedores, licencias, contratos, parados] = await Promise.all([
    prisma.campo.aggregate({ where: { activo: true }, _count: true, _sum: { superficieTotal: true, superficieProductiva: true } }),
    prisma.lote.count({ where: { activo: true } }),
    prisma.campania.findFirst({ where: { activo: true, estado: "EN_CURSO" }, orderBy: { nombre: "desc" } }),
    prisma.equipo.groupBy({ by: ["categoria", "estadoId"], where: { activo: true }, _count: true }),
    prisma.chofer.count({ where: { activo: true, estado: "ACTIVO" } }),
    prisma.cliente.count({ where: { activo: true } }),
    prisma.proveedor.count({ where: { activo: true } }),
    prisma.chofer.findMany({ where: { activo: true, licenciaVencimiento: { lte: en30 } }, orderBy: { licenciaVencimiento: "asc" } }),
    prisma.campo.findMany({ where: { activo: true, tenencia: "ALQUILADO", vencimientoContrato: { lte: new Date(Date.now() + 90 * 86400000) } }, orderBy: { vencimientoContrato: "asc" } }),
    prisma.historialEstadoEquipo.findMany({
      where: { hasta: null, estado: { cuentaParado: true }, equipo: { activo: true } },
      include: { equipo: true, estado: true },
      orderBy: { desde: "asc" },
    }),
  ]);
  const estados = await prisma.estadoEquipo.findMany({ orderBy: { orden: "asc" } });
  // Etapa 5: documentos y services por vencer, y consumos de combustible anormales de los últimos 60 días
  const [venc, consumos, combustibleMes, incompletas, ...revisar] = await Promise.all([
    vencimientos(),
    consumosPorEquipo(),
    prisma.cargaCombustible.aggregate({ where: { activo: true, fecha: { gte: inicioMes } }, _sum: { litros: true, importe: true } }),
    fichasIncompletas(),
    prisma.cliente.count({ where: { revisar: true, activo: true } }),
    prisma.productoCarga.count({ where: { revisar: true, activo: true } }),
    prisma.lugar.count({ where: { revisar: true, activo: true } }),
  ]);
  const hace60 = Date.now() - 60 * 86400000;
  const anormales = consumos.flatMap((c) => c.anormales.filter((a) => a.fecha.getTime() >= hace60).map((a) => ({ equipo: c.equipo, a })));
  const camiones = porEstado.filter((p) => p.categoria === "CAMION");
  const totalCamiones = camiones.reduce((a, p) => a + p._count, 0);
  const nombreEstado = (id: number) => estados.find((e) => e.id === id);

  const alertas: { texto: string; color: string; href: string }[] = [
    ...licencias.map((c) => {
      const a = alertaVencimiento(c.licenciaVencimiento);
      return { texto: `Licencia de ${c.nombre} ${c.apellido}: ${a?.texto ?? "vence " + fecha(c.licenciaVencimiento)}`, color: a?.color ?? "amber", href: `/choferes/${c.id}` };
    }),
    ...contratos.map((c) => {
      const d = diasHasta(c.vencimientoContrato);
      return { texto: `Contrato del campo ${c.nombre} ${d! < 0 ? "vencido" : `vence en ${d} días`} (${fecha(c.vencimientoContrato)})`, color: d! < 0 ? "red" : d! <= 30 ? "orange" : "amber", href: `/campos/${c.id}` };
    }),
    ...sinLiquidar.filter((x) => x._count >= 3).map((x) => { const c = choferesNom.find((y) => y.id === x.choferId); return { texto: `${c?.nombre} ${c?.apellido} tiene ${x._count} viajes pendientes de liquidar`, color: "amber", href: `/liquidaciones/nueva` }; }),
    ...aComprar.map((x) => ({ texto: `Comprar ${x.articulo.nombre}: stock ${num(x.stock.toString())}${x.pedido.gt(0) ? ` + pedido ${num(x.pedido.toString())}` : ""} de un mínimo de ${num(x.minimo.toString())} (sugerido ${num(x.sugerido.toString())} ${x.articulo.unidad.toLowerCase()})`, color: x.stock.lte(0) ? "red" : "orange", href: `/compras` })),
    ...(ocs("SOLICITADA") && tienePermiso(u, "compras.aprobar") ? [{ texto: `${ocs("SOLICITADA")} orden(es) de compra esperando aprobación`, color: "amber", href: "/compras?estado=SOLICITADA" }] : []),
    ...(vencidasCobrar.length ? [{ texto: `${vencidasCobrar.length} factura(s) de clientes vencidas sin cobrar por ${pesos(suma(vencidasCobrar))} (la más vieja: ${nombreComprobante(vencidasCobrar[0].comprobante)} de ${vencidasCobrar[0].comprobante.cliente.razonSocial})`, color: "orange", href: "/cuentas-corrientes" }] : []),
    ...pagarPronto.slice(0, 5).map((p) => ({ texto: `Pagar ${nombreComprobante(p.comprobante)} de ${p.comprobante.proveedor.razonSocial}: ${pesos(p.pendiente.toString())} (vence ${fecha(p.comprobante.vencimiento)})`, color: p.comprobante.vencimiento! < hoyUtc ? "red" : "amber", href: `/facturas-proveedores/${p.comprobante.id}` })),
    ...ocAtrasadas.map((o) => ({ texto: `${numeroOrden(o.numero)} de ${o.proveedor?.razonSocial ?? "—"}: entrega atrasada (prevista ${fecha(o.fechaEntrega)})`, color: "orange", href: `/compras/${o.id}` })),
    ...insumosVencen.map((m) => ({ texto: `${m.articulo.nombre} (lote ${m.loteProveedor ?? "—"}) vence el ${fecha(m.vencimiento)}`, color: "amber", href: `/stock?articulo=${m.articuloId}` })),
    ...transporte.sinRetorno.map((a) => ({ texto: a.texto, color: "orange", href: `/viajes/${a.id}` })),
    ...venc.filter((v) => (v.origen === "Documentación" || v.origen === "Mantenimiento") && v.nivel !== "AVISO").map((v) => ({ texto: `${v.origen}: ${v.titulo} — ${v.detalle}`, color: COLOR_NIVEL[v.nivel!], href: v.href })),
    ...([["clientes", "cliente(s)", "/clientes"], ["productos", "producto(s) transportado(s)", "/productos-carga"], ["lugares", "origen(es)/destino(s)", "/lugares"]] as const)
      .map(([, txt, href], i) => ({ n: revisar[i] as number, txt, href })).filter((x) => x.n > 0)
      .map((x) => ({ texto: `${x.n} ${x.txt} creado(s) desde un viaje con la ficha para completar`, color: "amber", href: x.href })),
    ...(incompletas.size ? [{ texto: `${incompletas.size} tractor(es)/acoplado(s) con la ficha incompleta (chofer, km, equipo o documentos)`, color: "amber", href: "/flota?solapa=vehiculos" }] : []),
    ...anormales.map(({ equipo, a }) => ({ texto: `Consumo anormal de ${equipo.interno}: ${num(a.litrosCada100.toString())} l/100 km (${num(a.desvioPorc.toString())} % sobre su promedio) entre ${num(a.desde)} y ${num(a.hasta)} km`, color: "orange", href: `/flota/combustible?equipo=${equipo.id}` })),
    ...parados.filter((h) => (Date.now() - h.desde.getTime()) / 86400000 >= diasAlerta).map((h) => {
      const dias = Math.floor((Date.now() - h.desde.getTime()) / 86400000);
      return { texto: `${h.equipo.interno} lleva ${dias} día${dias === 1 ? "" : "s"} en estado “${h.estado.nombre}”`, color: dias >= 3 ? "orange" : "amber", href: `/${CATEGORIA_A_SLUG[h.equipo.categoria]}/${h.equipo.id}` };
    }),
  ];

  return (
    <>
      <Encabezado titulo={`Hola, ${u.nombre.split(" ")[0]}`} subtitulo="Resumen general de la operación" />

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Agricultura</h2>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Campos" valor={campos._count} href="/campos" detalle={`${lotes} lotes activos`} />
        <Kpi titulo="Hectáreas totales" valor={num(campos._sum.superficieTotal ?? 0)} detalle={`${num(campos._sum.superficieProductiva ?? 0)} ha productivas`} />
        <Kpi titulo="Campaña en curso" valor={campaniaActual?.nombre ?? "—"} href="/campanias" />
        <Kpi titulo={`Producción ${campaniaCerrada?.nombre ?? ""}`} valor={`${num(agroTn)} t`} href="/rendimientos" detalle={agroHa ? `${num(Math.round((agroTn / agroHa) * 1000))} kg/ha promedio · costo ${pesos(agroTn ? agroCosto / agroTn : 0)}/t` : "Sin cosechas registradas"} />
        <Kpi titulo="Margen agrícola" valor={pesos(agroMargen)} href="/rendimientos" detalle={agroHa ? `${pesos(agroMargen / agroHa)} por ha cosechada` : undefined} />
      </div>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Transporte y flota</h2>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Tractores" valor={totalCamiones} href="/flota?solapa=vehiculos"
          detalle={<div className="mt-1 flex flex-wrap gap-1">{camiones.map((c) => { const e = nombreEstado(c.estadoId); return <Insignia key={c.estadoId} color={e?.color}>{e?.nombre}: {c._count}</Insignia>; })}</div>} />
        <Kpi titulo="Equipos (tractor + acoplado)" valor={unidades} href="/flota?solapa=unidades" detalle={`${porEstado.filter((p) => p.categoria === "ACOPLADO").reduce((a, p) => a + p._count, 0)} acoplados`} />
        <Kpi titulo="Maquinaria" valor={porEstado.filter((p) => p.categoria === "OTRO").reduce((a, p) => a + p._count, 0)} href="/flota?solapa=equipos" />
        <Kpi titulo="Choferes activos" valor={choferes} href="/choferes" />
        <Kpi titulo="Viajes en curso" valor={viajesActivos} href="/viajes?estado=activos" />
        <Kpi titulo="Combustible del mes" valor={pesos(combustibleMes._sum.importe ?? 0)} href="/flota/combustible" detalle={`${num(combustibleMes._sum.litros ?? 0)} litros`} />
        <Kpi titulo="Vencimientos" valor={venc.filter((v) => v.nivel === "VENCIDO" || v.nivel === "URGENTE").length} href="/flota/vencimientos" detalle={`${venc.length} en total a ${venc.length ? "revisar" : "—"}`} />
        <Kpi titulo="Viajes del mes" valor={viajesMes._count} href="/viajes" detalle={`${num(viajesMes._sum.toneladas ?? 0)} t transportadas`} />
        <Kpi titulo="Facturación del mes" valor={pesos(viajesMes._sum.importe ?? 0)} detalle="según tarifas de los viajes" />
        <Kpi titulo="Sin retorno cargado" valor={transporte.sinRetorno.length} href="/viajes" detalle={difMes !== null ? `Diferencia del mes destino − origen: ${num(difMes.toFixed(3))} t` : undefined} />
      </div>

      {er && (
        <>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Rentabilidad del mes</h2>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi titulo="Resultado (todas las áreas)" valor={<span className={er.resultado.isNegative() ? "text-red-700" : ""}>{pesos(er.resultado.toString())}</span>} href="/rentabilidad" detalle={`ingresos ${pesos(er.ingresos.toString())}`} />
            {er.secciones.slice(0, 2).map((s) => <Kpi key={s.titulo} titulo={`Resultado ${s.titulo.toLowerCase()}`} valor={<span className={s.resultado.isNegative() ? "text-red-700" : ""}>{pesos(s.resultado.toString())}</span>} href="/rentabilidad" />)}
            <Kpi titulo="Camión más rentable" valor={camionesOrden[0] ? (camionesOrden[0].equipo.patente ?? camionesOrden[0].equipo.interno) : "—"} href="/rentabilidad?vista=camiones" detalle={camionesOrden[0] ? `margen ${pesos(camionesOrden[0].ind.margen.toString())}${camionesOrden.length > 1 ? ` · menos rentable: ${camionesOrden.at(-1)!.equipo.patente ?? camionesOrden.at(-1)!.equipo.interno}` : ""}` : "sin viajes en el mes"} />
          </div>
        </>
      )}

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Compras y stock</h2>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Compras para aprobar" valor={ocs("SOLICITADA")} href="/compras?estado=SOLICITADA" detalle={ocs("APROBADA") ? `${ocs("APROBADA")} aprobada(s) por emitir` : undefined} />
        <Kpi titulo="Compras por recibir" valor={ocs("EMITIDA") + ocs("PARCIAL")} href="/compras?estado=PENDIENTES" detalle={ocAtrasadas.length ? `${ocAtrasadas.length} con entrega atrasada` : undefined} />
        <Kpi titulo="Comprometido en compras" valor={pesos(ocComprometido._sum.total ?? 0)} detalle="aprobado y todavía sin recibir" />
        <Kpi titulo="Artículos para comprar" valor={aComprar.length} href="/compras" detalle="debajo del mínimo, contando lo pedido" />
      </div>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Comercial y finanzas</h2>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi titulo="Clientes" valor={clientes} href="/clientes" />
        <Kpi titulo="Proveedores" valor={proveedores} href="/proveedores" />
        <Kpi titulo="Cuentas por cobrar" valor={pesos(suma(porCobrar))} href="/cuentas-corrientes" detalle={vencidasCobrar.length ? `${pesos(suma(vencidasCobrar))} vencido` : "sin vencidos"} />
        <Kpi titulo="Cuentas por pagar" valor={pesos(suma(porPagar))} href="/cuentas-corrientes?lado=proveedores" detalle={pagarPronto.length ? `${pesos(suma(pagarPronto))} vence en 7 días o antes` : undefined} />
        <Kpi titulo="Caja y bancos" valor={pesos(disponible)} href="/tesoreria" detalle={`${cajas.length} cuenta(s)`} />
      </div>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Alertas</h2>
      <div className="tarjeta divide-y divide-gray-100">
        {alertas.length === 0 ? <p className="p-4 text-sm text-gray-500">Sin alertas por ahora ✔</p> : alertas.map((a, i) => (
          <Link key={i} href={a.href} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-gray-50">
            <Insignia color={a.color}>!</Insignia> {a.texto}
          </Link>
        ))}
      </div>
    </>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { requerirUsuario, tienePermiso } from "@/lib/auth";
import { alertasTransporte, parametroNumero } from "@/lib/viajes/consultas";
import { ESTADOS_ACTIVOS } from "@/lib/viajes/calculos";
import { prisma } from "@/lib/db";
import { num, fecha, diasHasta, pesos } from "@/lib/formato";
import { alertaVencimiento } from "@/lib/entidades/presentacion";
import { CATEGORIA_A_SLUG } from "@/lib/flota";
import { Encabezado, Insignia, Kpi } from "@/components/ui";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const u = await requerirUsuario();
  if (!tienePermiso(u, "dashboard.ver")) redirect(tienePermiso(u, "chofer_app.ver") ? "/chofer" : "/sin-acceso");
  const diasAlerta = await parametroNumero("DIAS_PARADO_ALERTA", 2);
  const inicioMes = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const [transporte, viajesActivos, viajesMes] = await Promise.all([
    alertasTransporte(),
    prisma.viaje.count({ where: { estado: { in: ESTADOS_ACTIVOS } } }),
    prisma.viaje.aggregate({ where: { fecha: { gte: inicioMes }, estado: { not: "CANCELADO" } }, _count: true, _sum: { importe: true, toneladas: true, kmCargados: true, kmVacios: true } }),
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
    ...transporte.sinRetorno.map((a) => ({ texto: a.texto, color: "orange", href: `/viajes/${a.id}` })),
    ...transporte.excesivos.map((a) => ({ texto: a.texto, color: "amber", href: `/viajes/${a.id}` })),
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
        <Kpi titulo="Producción / margen" valor="—" detalle="Disponible desde la Etapa 3 (cosechas)" />
      </div>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Transporte y flota</h2>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Camiones" valor={totalCamiones} href="/camiones"
          detalle={<div className="mt-1 flex flex-wrap gap-1">{camiones.map((c) => { const e = nombreEstado(c.estadoId); return <Insignia key={c.estadoId} color={e?.color}>{e?.nombre}: {c._count}</Insignia>; })}</div>} />
        <Kpi titulo="Acoplados" valor={porEstado.filter((p) => p.categoria === "ACOPLADO").reduce((a, p) => a + p._count, 0)} href="/acoplados" />
        <Kpi titulo="Otros equipos" valor={porEstado.filter((p) => p.categoria === "OTRO").reduce((a, p) => a + p._count, 0)} href="/equipos" />
        <Kpi titulo="Choferes activos" valor={choferes} href="/choferes" />
        <Kpi titulo="Viajes en curso" valor={viajesActivos} href="/viajes?estado=activos" />
        <Kpi titulo="Viajes del mes" valor={viajesMes._count} href="/viajes" detalle={`${num(viajesMes._sum.toneladas ?? 0)} t transportadas`} />
        <Kpi titulo="Facturación del mes" valor={pesos(viajesMes._sum.importe ?? 0)} detalle="según tarifas de los viajes" />
        <Kpi titulo="Sin retorno (fuera de zona)" valor={transporte.sinRetorno.length} href="/viajes/retornos" detalle={`Km cargados/vacíos del mes: ${num(viajesMes._sum.kmCargados ?? 0)} / ${num(viajesMes._sum.kmVacios ?? 0)}`} />
      </div>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Comercial</h2>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Clientes" valor={clientes} href="/clientes" />
        <Kpi titulo="Proveedores" valor={proveedores} href="/proveedores" />
        <Kpi titulo="Cuentas por cobrar" valor="—" detalle="Disponible desde la Etapa 7" />
        <Kpi titulo="Cuentas por pagar" valor="—" detalle="Disponible desde la Etapa 7" />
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

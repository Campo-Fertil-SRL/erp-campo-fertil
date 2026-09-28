import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ultimosPorServicio } from "@/lib/flota/mantenimiento";
import { proximoMantenimiento } from "@/lib/flota/calculos";
import { parametroNumero } from "@/lib/viajes/consultas";
import { umbralesAviso } from "@/lib/flota/vencimientos";
import { fecha, num, pesos } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { FormMantenimiento } from "../FormMantenimiento";
import { anularMantenimientoAccion } from "../acciones";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Mantenimiento" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "fecha", titulo: "Fecha", fija: true }, { clave: "equipo", titulo: "Equipo" }, { clave: "tipo", titulo: "Tipo" }, { clave: "servicio", titulo: "Servicio" },
  { clave: "taller", titulo: "Taller" }, { clave: "repuestos", titulo: "Repuestos" }, { clave: "manoObra", titulo: "Mano de obra", numerica: true },
  { clave: "costoRepuestos", titulo: "Costo repuestos", numerica: true }, { clave: "total", titulo: "Total", numerica: true }, { clave: "acciones", titulo: "Anular" },
];

export default async function Mantenimiento({ searchParams }: { searchParams: Promise<{ equipo?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("mantenimiento.ver");
  const sp = await searchParams;
  const vistas = await vistasPantalla(u, "mantenimiento", sp, "/flota/mantenimiento");
  const [lista, ultimos, equipos, talleres, repuestos, depositos, avisoKm, umbrales] = await Promise.all([
    prisma.mantenimiento.findMany({ where: sp.equipo ? { equipoId: Number(sp.equipo) } : {}, include: { equipo: true, taller: true, repuestos: { include: { articulo: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 200 }),
    ultimosPorServicio(),
    prisma.equipo.findMany({ where: { activo: true }, orderBy: [{ categoria: "asc" }, { interno: "asc" }] }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: [{ rubro: "asc" }, { razonSocial: "asc" }] }),
    prisma.articulo.findMany({ where: { activo: true, tipo: "REPUESTO" }, include: { stock: true }, orderBy: { nombre: "asc" } }),
    prisma.deposito.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    parametroNumero("MANTENIMIENTO_AVISO_KM", 2000),
    umbralesAviso(),
  ]);
  const proximos = ultimos.map((m) => ({ m, estado: proximoMantenimiento(m, { hoy: new Date(), km: m.equipo.kilometros, horas: m.equipo.horas }, { dias: umbrales[0], km: avisoKm, horas: 50 }) }));
  const servicios = [...new Set(lista.map((m) => m.servicio))].slice(0, 30);
  const talleresOrden = [...talleres.filter((t) => t.rubro === "TALLER"), ...talleres.filter((t) => t.rubro !== "TALLER")];
  return (
    <>
      <Encabezado titulo="Mantenimiento" subtitulo="Preventivo y correctivo. Los repuestos salen del stock (su costo no se vuelve a cargar)." />
      {tienePermiso(u, "mantenimiento.crear") && (
        <div className="mb-5">
          <FormMantenimiento
            equipos={equipos.map((e) => ({ valor: String(e.id), etiqueta: `${e.interno}${e.patente ? ` · ${e.patente}` : ""}${e.kilometros ? ` · ${e.kilometros.toLocaleString("es-AR")} km` : ""}` }))}
            talleres={talleresOrden.map((t) => ({ valor: String(t.id), etiqueta: t.razonSocial }))}
            repuestos={repuestos.map((a) => ({ valor: String(a.id), etiqueta: a.nombre, stock: num(a.stock.reduce((s, x) => s + Number(x.cantidad), 0)) }))}
            depositos={depositos.map((d) => ({ valor: String(d.id), etiqueta: d.nombre }))}
            servicios={servicios}
          />
        </div>
      )}
      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <h2 className="mb-2 font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Próximos services</h2>
        {proximos.length === 0 ? <Vacio>No hay services con próxima fecha, km u horas cargados.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Equipo</th><th>Servicio</th><th>Último</th><th>Próximo</th><th>Situación</th></tr></thead>
            <tbody>
              {proximos.map(({ m, estado }) => (
                <tr key={m.id}>
                  <td className="font-medium">{m.equipo.interno}</td>
                  <td>{m.servicio}</td>
                  <td>{fecha(m.fecha)}{m.km ? ` · ${num(m.km)} km` : ""}</td>
                  <td>{[m.proximaFecha ? fecha(m.proximaFecha) : null, m.proximoKm ? `${num(m.proximoKm)} km` : null, m.proximasHoras ? `${num(m.proximasHoras)} h` : null].filter(Boolean).join(" · ")}</td>
                  <td>{estado ? <Insignia color={estado.vencido ? "red" : "amber"}>{estado.motivos.map((x) => x.texto).join(" · ")}</Insignia> : <Insignia color="green">Al día</Insignia>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>Todavía no hay mantenimientos.</Vacio>}
        filas={lista.map((m) => {
          const reps = m.repuestos.filter((r) => r.tipo === "CONSUMO").map((r) => `${r.articulo.nombre} × ${num(r.cantidad.abs())}`).join(", ");
          return {
            id: m.id, clase: m.anulado ? "line-through opacity-50" : undefined,
            celdas: {
              fecha: cel(<span className="whitespace-nowrap">{fecha(m.fecha)}</span>, m.fecha),
              equipo: cel(<span className="font-medium">{m.equipo.interno}</span>, m.equipo.interno),
              tipo: cel(<Insignia color={m.tipo === "PREVENTIVO" ? "blue" : "orange"}>{m.tipo === "PREVENTIVO" ? "Preventivo" : "Correctivo"}</Insignia>, m.tipo),
              servicio: cel(<>{m.servicio}{m.descripcion ? <div className="text-xs text-gray-500">{m.descripcion}</div> : null}</>, m.servicio),
              taller: cel(m.taller?.razonSocial ?? "Propio"),
              repuestos: cel(<span className="text-xs">{reps || "—"}</span>, reps || null),
              manoObra: cel(pesos(m.manoObra), m.manoObra), costoRepuestos: cel(pesos(m.costoRepuestos), m.costoRepuestos),
              total: cel(<span className="font-medium">{pesos(m.costoTotal)}</span>, m.costoTotal),
              acciones: cel(!m.anulado && tienePermiso(u, "mantenimiento.anular") ? <form action={anularMantenimientoAccion.bind(null, m.id)} className="flex gap-1"><input name="motivo" placeholder="Motivo" className="input !w-28 !py-1 text-xs" required /><button className="text-xs text-red-700 hover:underline">Anular</button></form> : "", null),
            },
          };
        })}
      />
    </>
  );
}

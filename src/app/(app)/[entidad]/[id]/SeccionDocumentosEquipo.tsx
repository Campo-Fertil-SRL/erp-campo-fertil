import { prisma } from "@/lib/db";
import { tienePermiso } from "@/lib/auth-core";
import { nivelVencimiento, COLOR_NIVEL } from "@/lib/flota/calculos";
import { umbralesAviso } from "@/lib/flota/vencimientos";
import { diasHasta, fecha } from "@/lib/formato";
import { FormRapido } from "@/components/FormRapido";
import { Insignia } from "@/components/ui";
import { agregarDocumentoAccion, quitarDocumentoAccion } from "../../flota/acciones";

const NIVEL: Record<string, string> = { VENCIDO: "Vencido", URGENTE: "Urgente", PROXIMO: "Próximo", AVISO: "Aviso" };

/** Documentación del vehículo o máquina: todos sus documentos (varios por tipo) y alta en la misma ficha. */
export async function SeccionDocumentosEquipo({ equipoId, ruta, permisos }: { equipoId: number; ruta: string; permisos: string[] }) {
  const [docs, tipos, umbrales] = await Promise.all([
    prisma.documento.findMany({ where: { equipoId, activo: true }, include: { tipoDocumento: true }, orderBy: [{ tipoDocumentoId: "asc" }, { vencimiento: "desc" }] }),
    prisma.tipoDocumento.findMany({ where: { activo: true, aplicaA: "EQUIPO" }, orderBy: { nombre: "asc" } }),
    umbralesAviso(),
  ]);
  const vigente = new Set<number>();
  const u = { permisos };
  return (
    <section className="tarjeta mb-5 p-4 md:p-5">
      <h2 className="mb-3 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Documentación ({docs.length})</h2>
      {docs.length === 0 ? <p className="mb-3 text-sm text-gray-500">Sin documentos cargados.</p> : (
        <div className="mb-3 overflow-x-auto">
          <table className="tabla">
            <thead><tr><th>Documento</th><th>Número / póliza</th><th>Emisión</th><th>Vencimiento</th><th>Situación</th><th>Observaciones</th><th></th></tr></thead>
            <tbody>
              {docs.map((d) => {
                // El más reciente de cada tipo es el vigente; los anteriores quedan como historial.
                const esVigente = !vigente.has(d.tipoDocumentoId);
                vigente.add(d.tipoDocumentoId);
                const n = esVigente ? nivelVencimiento(diasHasta(d.vencimiento), umbrales) : null;
                return (
                  <tr key={d.id} className={esVigente ? "" : "text-gray-400"}>
                    <td className="font-medium">{d.tipoDocumento.nombre}</td>
                    <td>{d.numero ?? "—"}</td>
                    <td>{fecha(d.emision)}</td>
                    <td>{fecha(d.vencimiento)}</td>
                    <td>{!esVigente ? "Reemplazado" : n ? <Insignia color={COLOR_NIVEL[n]}>{NIVEL[n]}{n !== "VENCIDO" ? ` · ${diasHasta(d.vencimiento)} d` : ""}</Insignia> : <Insignia color="green">Vigente</Insignia>}</td>
                    <td className="text-sm">{d.observaciones ?? ""}</td>
                    <td className="text-right">{tienePermiso(u, "documentacion.anular") && <form action={quitarDocumentoAccion.bind(null, d.id, ruta)}><button className="text-xs text-red-700 hover:underline">Quitar</button></form>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {tienePermiso(u, "documentacion.crear") && (
        <div className="rounded-md border border-dashed border-marca-300 p-3">
          <p className="mb-2 text-sm font-medium text-marca-800">+ Agregar documento</p>
          <FormRapido accion={agregarDocumentoAccion.bind(null, equipoId)} boton="Agregar" campos={[
            { nombre: "tipoDocumentoId", etiqueta: "Tipo", tipo: "opcion", requerido: true, opciones: tipos.map((t) => ({ valor: String(t.id), etiqueta: t.nombre })), ancho: "w-56" },
            { nombre: "numero", etiqueta: "Número / póliza", ancho: "w-40" },
            { nombre: "emision", etiqueta: "Emisión", tipo: "fecha", ancho: "w-40" },
            { nombre: "vencimiento", etiqueta: "Vencimiento", tipo: "fecha", requerido: true, ancho: "w-40" },
            { nombre: "observaciones", etiqueta: "Observaciones", ancho: "w-56" },
          ]} />
          <p className="mt-1 text-xs text-gray-500">Se pueden cargar varios documentos por equipo. Para renovar uno, cargá el nuevo: el anterior queda como historial.</p>
        </div>
      )}
    </section>
  );
}

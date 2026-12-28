import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { NOMBRE_TIPO, estadoBackups, tamano } from "@/lib/backups";
import { fechaHora } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";

export const metadata = { title: "Backups" };
export const dynamic = "force-dynamic";

export default async function Backups() {
  const u = await requerirPermisoPagina("configuracion.ver");
  const e = await estadoBackups();
  const descarga = tienePermiso(u, "configuracion.configurar");
  return (
    <>
      <Encabezado titulo="Backups" subtitulo="Copias de seguridad de la base de datos" volver="/configuracion" />
      {!e.disponible ? (
        process.env.VERCEL ? (
          // FB-453: en la nube no hay carpeta de backups
          <Aviso tipo="info">El ERP está en la nube: la base (Neon) guarda su propio historial y permite volver a cualquier momento reciente, y todas las noches se hace además una copia completa en Google Drive (carpeta <b>Backups ERP</b>).</Aviso>
        ) : (
          <Aviso tipo="info">La carpeta de backups no está disponible en este entorno ({e.dir}). En la PC del ERP los backups están en la carpeta <b>backups</b> del programa.</Aviso>
        )
      ) : (
        <>
          {e.ok
            ? <Aviso tipo="ok">Todo en orden: el último backup es de {fechaHora(e.ultimo!.fecha)}.</Aviso>
            : <Aviso tipo={e.problemas.every((p) => p.nivel === "info") ? "info" : "error"}>{e.problemas.map((p) => <span key={p.texto} className="block">⚠ {p.texto}</span>)}<span className="mt-1 block">Si no se resuelve solo, ejecutá <b>BACKUP ERP</b> en la PC del ERP y después <b>DIAGNOSTICAR ERP</b>.</span></Aviso>}
          <div className="mb-5 grid gap-3 sm:grid-cols-3">
            <div className="tarjeta p-4 text-sm"><p className="text-xs font-medium uppercase tracking-wide text-gray-500">Backup automático</p>
              <p className="mt-1 font-semibold">{e.auto ? `Cada ${e.auto.cadaHoras} h · se guardan los últimos ${e.auto.conservar}` : "Todavía no corrió"}</p>
              {e.auto && <p className="mt-1 text-xs text-gray-500">Último intento: {e.auto.fecha ? fechaHora(e.auto.fecha) : "—"} · {e.auto.resultado === "ok" ? "correcto" : "con error"}</p>}
            </div>
            <div className="tarjeta p-4 text-sm"><p className="text-xs font-medium uppercase tracking-wide text-gray-500">Copia fuera de la PC</p>
              <p className="mt-1 font-semibold">{e.auto?.copiaExterna ? "Activada" : "No configurada"}</p>
              <p className="mt-1 text-xs text-gray-500">{e.auto?.copiaExterna ? "Cada backup automático se copia también a la carpeta externa (ej. OneDrive)." : "Recomendado: indicar una carpeta de OneDrive o Google Drive en BACKUP_COPIA_DIR (ver docs/despliegue.md) o guardar un backup en un pendrive cada semana."}</p>
            </div>
            <div className="tarjeta p-4 text-sm"><p className="text-xs font-medium uppercase tracking-wide text-gray-500">Backups guardados</p>
              <p className="mt-1 font-semibold">{e.archivos.length} · {tamano(e.archivos.reduce((a, x) => a + x.bytes, 0))}</p>
              <p className="mt-1 text-xs text-gray-500">También se hace uno antes de cada actualización y de cada restauración.</p>
            </div>
          </div>
          <section className="tarjeta overflow-x-auto">
            {e.archivos.length === 0 ? <Vacio>No hay backups todavía.</Vacio> : (
              <table className="tabla">
                <thead><tr><th>Fecha</th><th>Tipo</th><th>Archivo</th><th className="text-right">Tamaño</th>{descarga && <th />}</tr></thead>
                <tbody>{e.archivos.map((a) => (
                  <tr key={a.nombre}>
                    <td className="whitespace-nowrap">{fechaHora(a.fecha)}</td>
                    <td><Insignia color={a.tipo === "auto" ? "green" : "gray"}>{NOMBRE_TIPO[a.tipo]}</Insignia></td>
                    <td className="font-mono text-xs">{a.nombre}</td>
                    <td className="text-right">{tamano(a.bytes)}</td>
                    {descarga && <td><a className="text-marca-700 hover:underline" href={`/api/backups/${a.nombre}`}>Descargar</a></td>}
                  </tr>
                ))}</tbody>
              </table>
            )}
          </section>
          <p className="mt-3 text-xs text-gray-500">Para volver a un backup se usa <b>RESTAURAR ERP</b> en la PC del ERP: antes de restaurar hace un backup del estado actual. El archivo descargado contiene todos los datos de la empresa: guardalo en un lugar seguro.</p>
        </>
      )}
    </>
  );
}

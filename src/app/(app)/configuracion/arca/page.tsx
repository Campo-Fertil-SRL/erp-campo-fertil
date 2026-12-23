import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ambienteArca, cuitValido, estadoCertificado, soloDigitos } from "@/lib/arca/config";
import { fecha } from "@/lib/formato";
import { Encabezado, Insignia } from "@/components/ui";
import { accionArca } from "./acciones";
import { FormArca } from "./FormArca";

export const metadata = { title: "ARCA" };

/** FB-285: conexión con ARCA (carta de porte electrónica) por razón social. */
export default async function ConfiguracionArca() {
  await requerirPermisoPagina("configuracion.configurar");
  const amb = ambienteArca();
  const rs = await prisma.razonSocial.findMany({ where: { activo: true }, orderBy: [{ predeterminada: "desc" }, { nombre: "asc" }] });
  const conPrueba = amb === "produccion"; // FB-466: el certificado de pruebas solo tiene sentido si el sistema trabaja en producción
  const filas = await Promise.all(rs.map(async (r) => {
    const valido = cuitValido(r.cuit ?? "");
    return { r, valido, e: valido ? await estadoCertificado(r.cuit!).catch(() => null) : null, ep: valido && conPrueba ? await estadoCertificado(r.cuit!, "homologacion").catch(() => null) : null };
  }));
  const formatoCuit = (c: string) => `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}`;
  return (
    <>
      <Encabezado titulo="ARCA · Carta de porte electrónica" subtitulo={`Para traer los datos de cada CTG en ingresos y egresos de planta · ambiente: ${amb === "produccion" ? "producción" : "homologación (pruebas)"}`} volver="/configuracion" />
      <section className="tarjeta mb-5 space-y-2 p-4 text-sm">
        <h2 className="font-semibold">Cómo se conecta (una sola vez por CUIT)</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Acá: <b>Generar pedido de certificado</b> y <b>Descargar pedido (.csr)</b>. La clave privada queda guardada solo en el servidor.</li>
          <li>En ARCA, con la clave fiscal del CUIT: <b>Administración de Certificados Digitales</b> → <b>Agregar alias</b> (por ejemplo «erp») → subí el archivo .csr → descargá el certificado (.crt).</li>
          <li>Acá: <b>Subir certificado</b> con ese .crt.</li>
          <li>En ARCA: <b>Administrador de Relaciones de Clave Fiscal</b> → <b>Nueva relación</b> → buscar el servicio <b>«Carta de Porte Electrónica»</b> (web service <i>wscpe</i>) → en Representante elegir el certificado (alias) del paso 2 → confirmar.</li>
          <li>Para <b>certificar granos</b> (FB-469): en el mismo Administrador de Relaciones, agregá también al certificado el servicio <b>«Liquidación Primaria de Granos»</b> (web service <i>wslpg</i>) y cargá abajo el N° de ingresos brutos y la actividad de depositario.</li>
          <li>Acá: <b>Probar conexión</b>. Si da bien, en Planta (ingreso directo o egreso) ponés el CTG y tocás «Traer de ARCA».</li>
        </ol>
        <p className="text-gray-600">Con la conexión, el sistema trae las cartas de porte por su CTG y también las emite (desde la ficha del egreso o del ingreso), las anula y confirma el arribo y la definitiva de lo que recibe la planta (FB-465). Cada razón social emite con su número de sucursal. ARCA solo muestra las cartas de porte donde figura ese CUIT.</p>
      </section>
      <div className="space-y-4">
        {filas.map(({ r, valido, e, ep }) => (
          <section key={r.id} className="tarjeta p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">{r.nombre}</h2>
              <span className="text-sm text-gray-600">{valido ? `CUIT ${formatoCuit(soloDigitos(r.cuit))}` : "sin CUIT válido"}</span>
              {e?.certificado ? (e.certificado.coincide ? (e.certificado.vence > new Date() ? <Insignia color="green">Certificado cargado · vence {fecha(e.certificado.vence)}</Insignia> : <Insignia color="red">Certificado vencido</Insignia>) : <Insignia color="red">El certificado no corresponde a la clave</Insignia>)
                : e?.tienePedido ? <Insignia color="amber">Pedido generado · falta el certificado</Insignia> : valido ? <Insignia>Sin conectar</Insignia> : null}
            </div>
            {valido ? <FormArca id={r.id} accion={accionArca} tienePedido={!!e?.tienePedido} tieneCertificado={!!e?.certificado?.coincide} sucursalCpe={r.sucursalCpe} sucursalCpeCampo={r.sucursalCpeCampo} cg={{ iibb: r.iibbCg, pto: r.ptoEmisionCg, actividad: r.actividadCg }} />
              : <p className="text-sm text-gray-600">Cargale el CUIT en <Link className="text-marca-700 underline" href="/razones-sociales">Razones sociales</Link> para poder conectarla.</p>}
            {valido && conPrueba && (
              <details className="mt-4 border-t pt-3 text-sm">
                <summary className="cursor-pointer font-medium">
                  Certificado de pruebas (para practicar la emisión, sin validez){" "}
                  {ep?.certificado?.coincide ? <Insignia color="green">Cargado · vence {fecha(ep.certificado.vence)}</Insignia> : ep?.tienePedido ? <Insignia color="amber">Pedido generado · falta el certificado</Insignia> : <Insignia>Sin cargar</Insignia>}
                </summary>
                <ol className="my-3 list-decimal space-y-1 pl-5 text-gray-700">
                  <li>Acá: <b>Generar pedido de certificado</b> y <b>Descargar pedido (.csr)</b>.</li>
                  <li>En ARCA, con la clave fiscal: <b>Administrador de Relaciones de Clave Fiscal</b> → <b>Adherir servicio</b> → <b>«WSASS - Autogestión Certificados Homologación»</b>. Entrá a WSASS → <b>Nuevo certificado</b>: un nombre (por ejemplo «erp-prueba») y pegá el contenido del .csr (abrilo con el Bloc de notas) → copiá el certificado que aparece y guardalo en un archivo .crt.</li>
                  <li>Acá: <b>Subir certificado</b> con ese .crt.</li>
                  <li>En WSASS: <b>Crear autorización a servicio</b> → el certificado del paso 2, CUIT representado {formatoCuit(soloDigitos(r.cuit))} y el servicio <b>wscpe - Carta de Porte Electrónica</b>.</li>
                  <li>Acá: <b>Probar conexión</b>. Después, en la ficha del egreso o del ingreso aparece <b>«Emitir una de prueba»</b>.</li>
                </ol>
                <FormArca id={r.id} accion={accionArca} tienePedido={!!ep?.tienePedido} tieneCertificado={!!ep?.certificado?.coincide} amb="homologacion" />
              </details>
            )}
          </section>
        ))}
        {!filas.length && <p className="text-sm text-gray-600">No hay razones sociales. Cargalas en <Link className="text-marca-700 underline" href="/razones-sociales">Razones sociales</Link>.</p>}
      </div>
    </>
  );
}

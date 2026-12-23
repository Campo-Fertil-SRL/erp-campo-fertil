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
  const filas = await Promise.all(rs.map(async (r) => ({ r, valido: cuitValido(r.cuit ?? ""), e: cuitValido(r.cuit ?? "") ? await estadoCertificado(r.cuit!).catch(() => null) : null })));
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
          <li>Acá: <b>Probar conexión</b>. Si da bien, en Planta (ingreso directo o egreso) ponés el CTG y tocás «Traer de ARCA».</li>
        </ol>
        <p className="text-gray-600">Con la conexión, el sistema trae las cartas de porte por su CTG y también las emite (desde la ficha del egreso o del ingreso), las anula y confirma el arribo y la definitiva de lo que recibe la planta (FB-465). Cada razón social emite con su número de sucursal. ARCA solo muestra las cartas de porte donde figura ese CUIT.</p>
      </section>
      <div className="space-y-4">
        {filas.map(({ r, valido, e }) => (
          <section key={r.id} className="tarjeta p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">{r.nombre}</h2>
              <span className="text-sm text-gray-600">{valido ? `CUIT ${formatoCuit(soloDigitos(r.cuit))}` : "sin CUIT válido"}</span>
              {e?.certificado ? (e.certificado.coincide ? (e.certificado.vence > new Date() ? <Insignia color="green">Certificado cargado · vence {fecha(e.certificado.vence)}</Insignia> : <Insignia color="red">Certificado vencido</Insignia>) : <Insignia color="red">El certificado no corresponde a la clave</Insignia>)
                : e?.tienePedido ? <Insignia color="amber">Pedido generado · falta el certificado</Insignia> : valido ? <Insignia>Sin conectar</Insignia> : null}
            </div>
            {valido ? <FormArca id={r.id} accion={accionArca} tienePedido={!!e?.tienePedido} tieneCertificado={!!e?.certificado?.coincide} sucursalCpe={r.sucursalCpe} />
              : <p className="text-sm text-gray-600">Cargale el CUIT en <Link className="text-marca-700 underline" href="/razones-sociales">Razones sociales</Link> para poder conectarla.</p>}
          </section>
        ))}
        {!filas.length && <p className="text-sm text-gray-600">No hay razones sociales. Cargalas en <Link className="text-marca-700 underline" href="/razones-sociales">Razones sociales</Link>.</p>}
      </div>
    </>
  );
}

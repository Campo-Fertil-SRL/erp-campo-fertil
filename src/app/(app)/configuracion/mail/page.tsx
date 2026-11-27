import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { estadoMail } from "@/lib/mail";
import { fecha } from "@/lib/formato";
import { Encabezado, Insignia } from "@/components/ui";
import { accionMail } from "./acciones";
import { FormMail } from "./FormMail";

export const metadata = { title: "Mail" };

/** FB-297: cuenta de mail con la que el sistema manda los recordatorios del calendario. */
export default async function ConfiguracionMail() {
  await requerirPermisoPagina("configuracion.configurar");
  const actual = await estadoMail();
  const errores = await prisma.ocurrenciaEvento.findMany({ where: { avisoError: { not: null }, avisoEnviadoEn: null }, include: { evento: { select: { titulo: true } } }, orderBy: { fecha: "asc" }, take: 10 });
  return (
    <>
      <Encabezado titulo="Mail para recordatorios" subtitulo="Cuenta con la que el sistema manda los avisos del calendario" volver="/configuracion" />
      <section className="tarjeta mb-5 space-y-2 p-4 text-sm">
        <h2 className="font-semibold">Con una cuenta de Gmail (una sola vez)</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Entrá a la cuenta de Google que va a mandar los avisos → <b>Gestionar tu cuenta</b> → <b>Seguridad</b> → activá la <b>Verificación en 2 pasos</b> (si no la tiene).</li>
          <li>En esa misma cuenta buscá <b>«Contraseñas de aplicaciones»</b> → nombre «ERP» → <b>Crear</b>. Google te muestra una clave de 16 letras.</li>
          <li>Acá: servidor <b>smtp.gmail.com</b>, puerto <b>465</b>, el mail de esa cuenta y esa clave de 16 letras → <b>Guardar</b> → <b>Mandar mail de prueba</b>.</li>
        </ol>
        <p className="text-gray-600">Con otra cuenta (la del dominio de la empresa) usá los datos SMTP que te dé el proveedor del correo. La contraseña queda guardada solo en el servidor.</p>
      </section>
      <section className="tarjeta p-4">
        <div className="mb-3">{actual.configurado ? <Insignia color="green">Configurado · {actual.usuario}</Insignia> : <Insignia color="amber">Sin configurar: los recordatorios no se mandan</Insignia>}</div>
        <FormMail accion={accionMail} actual={actual} />
      </section>
      {errores.length > 0 && (
        <section className="tarjeta mt-5 p-4 text-sm">
          <h2 className="mb-2 font-semibold text-red-800">Recordatorios que no se pudieron mandar (se reintentan solos)</h2>
          <ul className="space-y-1">{errores.map((x) => <li key={x.id}>{fecha(x.fecha)} · {x.evento.titulo}: <span className="text-red-700">{x.avisoError}</span></li>)}</ul>
        </section>
      )}
    </>
  );
}

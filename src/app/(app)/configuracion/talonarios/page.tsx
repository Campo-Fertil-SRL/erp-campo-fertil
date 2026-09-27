import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso, requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { fijarProximo, listarTalonarios, numeroComprobante, TALONARIOS, type CodigoTalonario } from "@/lib/talonarios";
import { Aviso, Encabezado } from "@/components/ui";

export const metadata = { title: "Talonarios" };

async function fijarAccion(codigo: CodigoTalonario, f: FormData) {
  "use server";
  const u = await requerirPermiso("configuracion.configurar");
  let msg = "Próximo número actualizado.";
  try { await fijarProximo(codigo, Number(String(f.get("proximo") ?? "").replace(/\D/g, "")), u.id); } catch (e) { msg = `Error: ${(e as Error).message}`; }
  revalidatePath("/configuracion/talonarios");
  redirect(`/configuracion/talonarios?ok=${encodeURIComponent(msg)}`);
}

/** Talonarios de los comprobantes internos (FB-030). */
export default async function Talonarios({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("configuracion.ver");
  const ok = (await searchParams).ok;
  const lista = await listarTalonarios();
  const puede = tienePermiso(u, "configuracion.configurar");
  return (
    <>
      <Encabezado titulo="Talonarios" subtitulo="Numeración propia y correlativa de cada comprobante interno" volver="/configuracion" />
      {ok && <Aviso tipo={ok.startsWith("Error") ? "error" : "ok"}>{ok}</Aviso>}
      <div className="tarjeta overflow-x-auto">
        <table className="tabla">
          <thead><tr><th>Comprobante</th><th>Prefijo</th><th>Último emitido</th><th>Próximo número</th>{puede && <th>Cambiar el próximo</th>}</tr></thead>
          <tbody>
            {lista.map((t) => (
              <tr key={t.codigo}>
                <td className="font-medium">{t.nombre}</td>
                <td>{t.prefijo}-</td>
                <td>{t.ultimo ? numeroComprobante(t.codigo, t.ultimo) : "—"}</td>
                <td className="font-medium">{numeroComprobante(t.codigo, t.proximo)}</td>
                {puede && (
                  <td>
                    <form action={fijarAccion.bind(null, t.codigo)} className="flex gap-2">
                      <input name="proximo" inputMode="numeric" defaultValue={t.proximo} className="input w-28" aria-label={`Próximo número de ${TALONARIOS[t.codigo].nombre}`} />
                      <button className="btn-secundario !py-1.5 text-sm">Guardar</button>
                    </form>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-gray-600">
        Cada comprobante toma su número al guardarse y nunca se repite: un comprobante anulado conserva el suyo. Podés adelantar el próximo número (por ejemplo, para seguir un talonario de papel), pero nunca volver atrás de un número ya usado.
        Las facturas y notas de crédito/débito llevan su propia numeración por tipo, letra y punto de venta.
      </p>
    </>
  );
}

import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { pesos } from "@/lib/formato";
import { resumenChoferes } from "@/lib/choferes/cuentaCorriente";
import { Aviso, Encabezado, Vacio } from "@/components/ui";
import { PanelChofer, type AccionPanel } from "./PanelChofer";

export const metadata = { title: "Cuenta corriente de choferes" };
const ACCIONES: AccionPanel[] = ["liquidacion", "adelanto", "pago", "ajuste"];

/**
 * Cuenta corriente de choferes (FB-030/FB-042): a la izquierda la lista de choferes con su saldo; al tildar uno,
 * su cuenta corriente aparece al costado, con los botones de liquidación, adelanto, pago y ajuste en la misma pantalla.
 */
export default async function CuentasChoferes({ searchParams }: { searchParams: Promise<{ chofer?: string; accion?: string; ok?: string; desde?: string; hasta?: string; ver?: string; mostrar?: string }> }) {
  const u = await requerirPermisoPagina("cuenta_corriente_choferes.ver");
  const sp = await searchParams;
  const filas = await resumenChoferes();
  const elegido = Number(sp.chofer) || null;
  const accion = ACCIONES.includes(sp.accion as AccionPanel) ? (sp.accion as AccionPanel) : null;
  return (
    <>
      <Encabezado titulo="Cuenta corriente de choferes" subtitulo="Tildá un chofer para ver su cuenta corriente y liquidar, dar un adelanto o pagarle">
        {/* Listados completos (ya no están en el menú, FB-051) */}
        {tienePermiso(u, "liquidaciones.ver") && <Link href="/liquidaciones" className="btn-secundario">Liquidaciones</Link>}
        {tienePermiso(u, "adelantos.ver") && <Link href="/adelantos" className="btn-secundario">Adelantos</Link>}
        <Link href="/ajustes-choferes" className="btn-secundario">Ajustes</Link>
        {tienePermiso(u, "pagos_choferes.ver") && <Link href="/pagos-choferes" className="btn-secundario">Órdenes de pago</Link>}
      </Encabezado>
      {sp.ok && <Aviso tipo={sp.ok.startsWith("Error") ? "error" : "ok"}>{sp.ok}</Aviso>}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(15rem,20rem)_1fr]">
        <nav className="tarjeta overflow-hidden" aria-label="Choferes">
          {filas.length === 0 ? <Vacio>No hay choferes activos.</Vacio> : (
            <ul className="divide-y divide-gray-100">
              {filas.map((f) => {
                const activo = f.chofer.id === elegido;
                return (
                  <li key={f.chofer.id}>
                    <Link href={activo ? "/cuenta-corriente-choferes" : `/cuenta-corriente-choferes?chofer=${f.chofer.id}`} aria-current={activo ? "true" : undefined} className={`flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-marca-50 ${activo ? "bg-marca-50" : ""}`}>
                      <span aria-hidden className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] leading-none ${activo ? "border-marca-600 bg-marca-600 text-white" : "border-gray-400 bg-white"}`}>{activo ? "✓" : ""}</span>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate ${activo ? "font-semibold text-marca-900" : "font-medium"}`}>{f.chofer.numero} - {f.chofer.apellido}, {f.chofer.nombre}</span>
                        {(f.liquidacionesAPagar > 0 || f.adelantosSinDescontar > 0) && <span className="block text-xs text-gray-500">{[f.liquidacionesAPagar ? `${f.liquidacionesAPagar} liq. a pagar` : "", f.adelantosSinDescontar ? `${f.adelantosSinDescontar} adelanto(s)` : ""].filter(Boolean).join(" · ")}</span>}
                      </span>
                      <span className={`whitespace-nowrap text-right font-medium ${f.saldo.isNegative() ? "text-red-700" : f.saldo.gt(0) ? "text-green-700" : "text-gray-500"}`}>{pesos(f.saldo)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </nav>
        {elegido ? <PanelChofer u={u} choferId={elegido} accion={accion} desde={sp.desde} hasta={sp.hasta} mostrar={sp.mostrar} ver={/^[aj]\d+$/.test(sp.ver ?? "") ? sp.ver : undefined} /> : (
          <div className="tarjeta p-6"><Vacio>Tildá un chofer de la lista para ver su cuenta corriente.</Vacio></div>
        )}
      </div>
    </>
  );
}

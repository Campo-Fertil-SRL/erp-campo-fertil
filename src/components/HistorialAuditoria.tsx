import { prisma } from "@/lib/db";
import { fechaHora } from "@/lib/formato";

export async function HistorialAuditoria({ modulos, registroId }: { modulos: string[]; registroId: number }) {
  const filas = await prisma.auditoria.findMany({
    where: { modulo: { in: modulos }, registroId: String(registroId) },
    include: { usuario: { select: { nombre: true } } },
    orderBy: { fecha: "desc" },
    take: 30,
  });
  if (!filas.length) return null;
  return (
    <details className="tarjeta mt-5 p-4">
      <summary className="cursor-pointer text-sm font-semibold text-gray-700">Historial de cambios ({filas.length})</summary>
      <div className="mt-3 overflow-x-auto">
        <table className="tabla">
          <thead><tr><th>Fecha</th><th>Usuario</th><th>Operación</th><th>Cambios</th></tr></thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.id}>
                <td className="whitespace-nowrap">{fechaHora(f.fecha)}</td>
                <td>{f.usuario?.nombre ?? "—"}</td>
                <td>{f.operacion}</td>
                <td className="text-xs text-gray-600"><Cambios antes={f.antes} despues={f.despues} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function Cambios({ antes, despues }: { antes: unknown; despues: unknown }) {
  const a = (antes ?? {}) as Record<string, unknown>;
  const d = (despues ?? {}) as Record<string, unknown>;
  const claves = Object.keys(d).filter((k) => !["id", "creadoEn", "actualizadoEn", "passwordHash"].includes(k));
  if (!claves.length) return <>—</>;
  const fmt = (v: unknown) => (v === null || v === undefined || v === "" ? "∅" : typeof v === "object" ? JSON.stringify(v) : String(v));
  return (
    <ul className="space-y-0.5">
      {claves.slice(0, 12).map((k) => (
        <li key={k}><span className="font-medium">{k}</span>: {k in a ? <><s className="text-red-600">{fmt(a[k])}</s> → </> : null}<span className="text-green-700">{fmt(d[k])}</span></li>
      ))}
    </ul>
  );
}

import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ayerAr, camposDelEncargado, diaUtc, hoyAr, type Detalle } from "@/lib/agro/partesHacienda";
import { FormParte } from "./FormParte";
import { FormTraslado } from "./FormTraslado";
import { stockActual, trasladoHabilitado } from "@/lib/agro/stockHacienda";

export const metadata = { title: "Parte de hacienda" };
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const diaTexto = (s: string) => { const d = diaUtc(s); return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`; };

/** FB-239: pantalla del encargado de campo (celular): elige el campo (si tiene más de uno), HOY o AYER, y manda. */
export default async function ParteHacienda({ searchParams }: { searchParams: Promise<{ campo?: string; fecha?: string }> }) {
  const u = await requerirPermisoPagina("partes_hacienda.crear");
  const sp = await searchParams;
  const campos = await camposDelEncargado(u.id, new Date(), tienePermiso(u, "partes_hacienda_todos.crear")); // FB-292
  if (!campos.length) {
    return <div className="tarjeta mx-auto max-w-md p-6 text-center text-lg"><div className="text-6xl">🚜</div>No tenés ningún campo a cargo. Pedile a la oficina que te asigne el campo.</div>;
  }
  const hoy = hoyAr(), ayer = ayerAr();
  const fecha = sp.fecha === ayer ? ayer : hoy;
  const campo = campos.find((c) => String(c.id) === sp.campo) ?? (campos.length === 1 ? campos[0] : null);
  const partes = await prisma.parteHacienda.findMany({ where: { campoId: { in: campos.map((c) => c.id) }, fecha: { in: [diaUtc(hoy), diaUtc(ayer)] } } });
  const tiene = (campoId: number, f: string) => partes.find((p) => p.campoId === campoId && p.fecha.getTime() === diaUtc(f).getTime());
  if (!campo) {
    return (
      <div className="mx-auto max-w-md space-y-3">
        <p className="text-center text-2xl font-bold">🚜 ¿QUÉ CAMPO?</p>
        {campos.map((c) => (
          <Link key={c.id} href={`/parte?campo=${c.id}`} className="tarjeta flex items-center justify-between p-5 text-2xl font-bold">
            {c.nombre}<span className="text-4xl" aria-hidden>{tiene(c.id, hoy) ? "✅" : "👉"}</span>
          </Link>
        ))}
      </div>
    );
  }
  const actual = tiene(campo.id, fecha);
  // FB-247: lo que el sistema calcula que había hasta el día anterior (se propone en «Conté los animales»)
  const anterior = new Date(diaUtc(fecha).getTime() - 86400000).toISOString().slice(0, 10);
  const [previo, traslado] = await Promise.all([stockActual(campo.id, anterior), trasladoHabilitado()]);
  const { NACIDOS: sinClasificar = 0, ...porCategoria } = previo;
  const destinos = traslado ? await prisma.campo.findMany({ where: { activo: true, id: { not: campo.id } }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }) : [];
  const faltaAyer = !tiene(campo.id, ayer);
  return (
    <div className="mx-auto max-w-md space-y-3">
      <div className="text-center">
        {campos.length > 1 && <Link href="/parte" className="text-base text-marca-700 underline">🚜 cambiar de campo</Link>}
        <p className="text-2xl font-bold">🚜 {campo.nombre}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {[{ f: hoy, t: "HOY" }, { f: ayer, t: "AYER" }].map((x) => (
          <Link key={x.f} href={`/parte?campo=${campo.id}&fecha=${x.f}`} className={`rounded-2xl border-2 p-3 text-center ${x.f === fecha ? "border-marca-600 bg-marca-600 text-white" : "border-gray-300 bg-white"}`}>
            <span className="block text-2xl font-bold">📅 {x.t}</span>
            <span className="block text-sm">{diaTexto(x.f)} {tiene(campo.id, x.f) ? "✅" : x.f === ayer ? "⚠️" : ""}</span>
          </Link>
        ))}
      </div>
      {fecha === hoy && faltaAyer && <Link href={`/parte?campo=${campo.id}&fecha=${ayer}`} className="block rounded-2xl border-2 border-amber-300 bg-amber-50 p-3 text-center text-lg font-semibold">⚠️ AYER NO MANDASTE · tocá acá</Link>}
      {actual && <p className="rounded-2xl bg-green-50 p-2 text-center text-lg font-semibold text-green-800">✅ Ya mandaste este día. Podés corregirlo.</p>}
      <FormParte key={`${campo.id}-${fecha}`} campoId={campo.id} fecha={fecha} inicial={{ nacidos: actual?.nacidos ?? 0, detalle: (actual?.detalle ?? {}) as Detalle, conteo: (actual?.conteo ?? null) as Record<string, number> | null, observaciones: actual?.observaciones ?? "" }}
        stockPrevio={Object.fromEntries(Object.entries(porCategoria).filter(([, v]) => (v ?? 0) > 0)) as Record<string, number>} sinClasificar={Math.max(0, sinClasificar)} />
      {traslado && <FormTraslado key={`t-${campo.id}-${fecha}`} campoId={campo.id} fecha={fecha} destinos={destinos} />}
    </div>
  );
}

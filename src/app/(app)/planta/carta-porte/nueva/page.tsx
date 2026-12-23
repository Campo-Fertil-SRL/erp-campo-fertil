import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { Aviso, Encabezado } from "@/components/ui";
import { prefillCartaPorte } from "@/lib/arca/prefillCpe";
import { ambienteArca } from "@/lib/arca/config";
import { INTERVINIENTES } from "@/lib/arca/wscpeEmision";
import { FormCartaPorte } from "./FormCartaPorte";

export const metadata = { title: "Emitir carta de porte" };

/** FB-465: emitir la carta de porte automotor en ARCA, con lo que ya se sabe del egreso o del ingreso. */
export default async function NuevaCartaPorte({ searchParams }: { searchParams: Promise<{ egreso?: string; ingreso?: string }> }) {
  await requerirPermisoPagina("planta.editar");
  const sp = await searchParams;
  const p = await prefillCartaPorte({ egresoId: Number(sp.egreso) || null, ingresoId: Number(sp.ingreso) || null });
  if (!p) notFound();
  return (
    <>
      <Encabezado titulo="Emitir carta de porte automotor" subtitulo={`${p.titulo} · se emite en ARCA ${ambienteArca() === "homologacion" ? "(ambiente de PRUEBAS / homologación)" : ""}`} volver={p.volver} />
      {!p.razones.length ? <Aviso tipo="error">Ninguna razón social está conectada con ARCA. Cargá el certificado en Configuración → ARCA.</Aviso>
        : <FormCartaPorte p={p} intervinientes={INTERVINIENTES.map(([k, n]) => ({ clave: k, nombre: n }))} />}
    </>
  );
}

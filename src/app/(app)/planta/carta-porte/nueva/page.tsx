import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { Aviso, Encabezado } from "@/components/ui";
import { prefillCartaPorte } from "@/lib/arca/prefillCpe";
import { ambienteArca } from "@/lib/arca/config";
import { INTERVINIENTES } from "@/lib/arca/wscpeEmision";
import { FormCartaPorte } from "./FormCartaPorte";

export const metadata = { title: "Emitir carta de porte" };

/** FB-465: emitir la carta de porte automotor en ARCA, con lo que ya se sabe del egreso o del ingreso. */
export default async function NuevaCartaPorte({ searchParams }: { searchParams: Promise<{ egreso?: string; ingreso?: string; prueba?: string }> }) {
  await requerirPermisoPagina("planta.editar");
  const sp = await searchParams;
  // FB-466: ?prueba=1 → se emite en el ambiente de pruebas de ARCA (homologación), sin validez
  const prueba = sp.prueba === "1" && ambienteArca() === "produccion";
  const p = await prefillCartaPorte({ egresoId: Number(sp.egreso) || null, ingresoId: Number(sp.ingreso) || null, ambiente: prueba ? "homologacion" : undefined });
  if (!p) notFound();
  return (
    <>
      <Encabezado titulo={p.ambiente === "homologacion" ? "Carta de porte DE PRUEBA" : "Emitir carta de porte automotor"} subtitulo={`${p.titulo} · se emite en ARCA ${p.ambiente === "homologacion" ? "(ambiente de PRUEBAS / homologación)" : ""}`} volver={p.volver} />
      {p.ambiente === "homologacion" && <Aviso tipo="info">Modo prueba: se emite en el ambiente de pruebas de ARCA. No tiene validez, no se carga en el egreso ni en el ingreso y no habilita a ningún camión a viajar.</Aviso>}
      {!p.razones.length ? <Aviso tipo="error">{p.ambiente === "homologacion" ? "Ninguna razón social tiene el certificado de pruebas. Cargalo en Configuración → ARCA → «Certificado de pruebas»." : "Ninguna razón social está conectada con ARCA. Cargá el certificado en Configuración → ARCA."}</Aviso>
        : <FormCartaPorte p={p} intervinientes={INTERVINIENTES.map(([k, n]) => ({ clave: k, nombre: n }))} />}
    </>
  );
}

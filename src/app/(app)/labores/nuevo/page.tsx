import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { FormLabor } from "../FormLabor";
import { GuiaLabores } from "../GuiaLabores";
import { datosFormLabor } from "../datosForm";

export const metadata = { title: "Nueva labor" };

export default async function NuevaLabor({ searchParams }: { searchParams: Promise<{ siembra?: string }> }) {
  await requerirPermisoPagina("labores.crear");
  const { props, siembrasRaw } = await datosFormLabor();
  const sp = await searchParams;
  const s = sp.siembra ? siembrasRaw.find((x) => x.id === Number(sp.siembra)) : undefined;
  return (
    <>
      <Encabezado titulo="Nueva labor" subtitulo="Cada trabajo hecho en un campo o lote: siembra, pulverización, fertilización, cosecha, labranza…" volver="/labores" />
      <GuiaLabores />
      <FormLabor {...props} inicial={s ? { campaniaId: String(s.campaniaId), campoId: String(s.lote.campoId), loteId: String(s.loteId), siembraId: String(s.id), hectareas: s.superficieSembrada.toString() } : {}} />
    </>
  );
}

import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { num } from "@/lib/formato";
import { camposConSuperficieRepetida } from "@/lib/agro/superficies";
import { Aviso, Encabezado, Vacio } from "@/components/ui";
import { corregirSuperficiesAccion } from "../acciones";

export const metadata = { title: "Corregir superficies de campos" };

/** FB-043: campos importados con el total del campo repetido en cada lote. Se revisan y se corrigen con un clic. */
export default async function CorregirSuperficies({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("campos.ver");
  const ok = (await searchParams).ok;
  const lista = await camposConSuperficieRepetida();
  const puede = tienePermiso(u, "campos.editar");
  return (
    <>
      <Encabezado titulo="Corregir superficies de campos" subtitulo="Campos donde cada lote tiene la misma superficie que parece ser el total del campo" volver="/campos" />
      {ok && <Aviso>{ok}</Aviso>}
      <Aviso tipo="info">Al importar, la columna «Hectáreas» con el total del campo repetido en cada lote se tomó como la superficie de cada lote (ej. 7 lotes × 717 ha). Al corregir, ese número pasa a ser la <b>superficie total del campo</b> y la superficie de cada lote queda <b>para completar</b> en la ficha. No se tocan cultivos ni ganado, y queda registrado en la auditoría.</Aviso>
      {lista.length === 0 ? <div className="tarjeta p-6"><Vacio>No hay campos con este problema.</Vacio></div> : (
        <form action={corregirSuperficiesAccion} className="tarjeta overflow-x-auto p-4">
          <table className="tabla">
            <thead><tr><th></th><th>Campo</th><th className="text-right">Lotes</th><th className="text-right">Ha en cada lote</th><th className="text-right">Superficie del campo hoy</th><th className="text-right">Sembrado + ganado</th><th>Queda</th></tr></thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.id}>
                  <td><input type="checkbox" name="campo" value={c.id} defaultChecked={c.seguro} disabled={!puede} className="h-4 w-4 accent-marca-600" aria-label={`Corregir ${c.nombre}`} /></td>
                  <td className="font-medium">{c.nombre}{!c.seguro && <span className="block text-xs font-normal text-amber-700">Revisalo: la superficie del campo no coincide</span>}</td>
                  <td className="text-right">{c.lotes}</td>
                  <td className="text-right">{num(c.haPorLote)}</td>
                  <td className="text-right">{c.superficieCampo === null ? "—" : num(c.superficieCampo)}</td>
                  <td className="text-right">{num(c.usos)}</td>
                  <td>Campo {num(c.haPorLote)} ha · lotes para completar</td>
                </tr>
              ))}
            </tbody>
          </table>
          {puede && <button className="btn-primario mt-4">Corregir los tildados</button>}
        </form>
      )}
    </>
  );
}

import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { opcionesOrden } from "@/lib/compras/consultas";
import { reposicion } from "@/lib/compras/ordenes";
import { Aviso, Encabezado } from "@/components/ui";
import { FormOrden } from "../FormOrden";
import { guardarOrdenAccion } from "../acciones";

export const metadata = { title: "Nueva orden de compra" };

export default async function NuevaOrden({ searchParams }: { searchParams: Promise<{ reponer?: string; articulo?: string }> }) {
  const u = await requerirPermisoPagina("compras.crear");
  const sp = await searchParams;
  const opciones = await opcionesOrden();
  const precio = (id: number) => opciones.articulos.find((a) => a.valor === String(id));
  const aTexto = (v?: string) => (v ? String(Number(v)).replace(".", ",") : "");
  let lineas: { articuloId: string; cantidad: string; precioUnitario: string; alicuotaIva: string; detalle: string; moneda?: string }[] = [];
  if (sp.reponer) {
    const ids = sp.reponer === "todos" ? null : sp.reponer.split(",").map(Number);
    lineas = (await reposicion()).filter((r) => !ids || ids.includes(r.articulo.id)).map((r) => ({
      articuloId: String(r.articulo.id), cantidad: r.sugerido.toString().replace(".", ","), precioUnitario: aTexto(precio(r.articulo.id)?.precio), alicuotaIva: precio(r.articulo.id)?.alicuota ? String(Number(precio(r.articulo.id)!.alicuota)) : "21", detalle: "", moneda: precio(r.articulo.id)?.precio ? precio(r.articulo.id)?.moneda : "",
    }));
  } else if (sp.articulo) {
    const a = precio(Number(sp.articulo));
    if (a) lineas = [{ articuloId: a.valor, cantidad: "", precioUnitario: aTexto(a.precio), alicuotaIva: a.alicuota ? String(Number(a.alicuota)) : "21", detalle: "", moneda: a.precio ? a.moneda : "" }];
  }
  return (
    <>
      <Encabezado titulo="Nueva orden de compra" volver="/compras" />
      {sp.reponer && <Aviso tipo="info">Se cargaron los artículos por debajo del mínimo con la cantidad sugerida (mínimo − stock − lo ya pedido) y el último precio pagado. Revisalos antes de guardar.</Aviso>}
      <FormOrden accion={guardarOrdenAccion.bind(null, null)} opciones={opciones} valores={{ fecha: new Date().toISOString().slice(0, 10) }} lineas={lineas} cancelarHref="/compras" puedeEnviar={tienePermiso(u, "compras.crear")} />
    </>
  );
}

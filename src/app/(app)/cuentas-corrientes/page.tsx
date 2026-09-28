import Link from "next/link";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";
import { requerirPermisoPagina } from "@/lib/auth";
import { fecha, pesos } from "@/lib/formato";
import { TRAMOS, type TramoVencimiento } from "@/lib/finanzas/calculos";
import { deudaClientes, deudaProveedores } from "@/lib/finanzas/cuentaCorriente";
import { Encabezado, Kpi, Vacio } from "@/components/ui";

export const metadata = { title: "Cuentas corrientes" };

export default async function CuentasCorrientes({ searchParams }: { searchParams: Promise<{ lado?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("cuentas_corrientes.ver");
  const sp = await searchParams;
  const lado = sp.lado === "proveedores" ? "proveedores" : "clientes";
  const vistas = await vistasPantalla(u, `cuentas-corrientes-${lado}`, sp, "/cuentas-corrientes", { lado });
  const filas = lado === "clientes" ? await deudaClientes() : await deudaProveedores();
  const total = filas.reduce((t, f) => t + Number(f.saldo), 0), vencido = filas.reduce((t, f) => t + Number(f.vencido), 0);
  const tramos = Object.keys(TRAMOS) as TramoVencimiento[];
  const porTramo = tramos.map((t) => filas.reduce((a, f) => a + Number(f.porTramo[t]), 0));
  const tab = (l: string, t: string) => <Link href={`/cuentas-corrientes?lado=${l}`} className={`-mb-px border-b-2 px-3 py-2 font-titulo text-sm font-semibold uppercase tracking-wide ${lado === l ? "border-acento-500 text-marca-900" : "border-transparent text-gray-500 hover:text-marca-700"}`}>{t}</Link>;
  return (
    <>
      <Encabezado titulo="Cuentas corrientes" subtitulo={lado === "clientes" ? "Lo que nos deben los clientes" : "Lo que debemos a los proveedores"} />
      <nav className="mb-5 flex gap-1 border-b border-gray-200">{tab("clientes", "Clientes")}{tab("proveedores", "Proveedores")}</nav>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi titulo={lado === "clientes" ? "Total a cobrar" : "Total a pagar"} valor={pesos(total)} />
        <Kpi titulo="Vencido" valor={pesos(vencido)} />
        <Kpi titulo="A vencer" valor={pesos(porTramo[0])} />
        <Kpi titulo="Vencido hace más de 60 días" valor={pesos(porTramo[3] + porTramo[4])} />
      </div>
      <TablaVistas
        datos={vistas}
        columnas={[
          { clave: "nombre", titulo: lado === "clientes" ? "Cliente" : "Proveedor", fija: true }, { clave: "saldo", titulo: "Saldo", numerica: true },
          ...tramos.map((t) => ({ clave: t, titulo: TRAMOS[t], numerica: true })), { clave: "vencido", titulo: "Vencido", numerica: true, oculta: true }, { clave: "vto", titulo: "Próximo vto." },
        ] satisfies ColumnaTV[]}
        vacio={<Vacio>No hay saldos pendientes.</Vacio>}
        totales={{ nombre: "Total", saldo: pesos(total), vencido: pesos(vencido), ...Object.fromEntries(tramos.map((t, i) => [t, pesos(porTramo[i])])) }}
        filas={filas.map((f) => ({
          id: f.id,
          celdas: {
            nombre: cel(<Link className="font-medium text-marca-700 hover:underline" href={`/cuentas-corrientes/${lado}/${f.id}`}>{f.nombre}</Link>, f.nombre),
            saldo: cel(<span className={`font-semibold ${f.saldo.lt(0) ? "text-green-700" : ""}`}>{pesos(f.saldo.toString())}{f.saldo.lt(0) && <span className="block text-xs font-normal">a favor {lado === "clientes" ? "del cliente" : "nuestro"}</span>}</span>, Number(f.saldo)),
            ...Object.fromEntries(tramos.map((t, i) => [t, cel(<span className={i > 0 && f.porTramo[t].gt(0) ? "text-red-700" : ""}>{f.porTramo[t].gt(0) ? pesos(f.porTramo[t].toString()) : "—"}</span>, Number(f.porTramo[t]))])),
            vencido: cel(pesos(f.vencido.toString()), Number(f.vencido)),
            vto: cel(<span className="whitespace-nowrap">{fecha(f.proximoVencimiento)}</span>, f.proximoVencimiento),
          },
        }))}
      />
      <p className="mt-2 text-xs text-gray-500">El saldo incluye pagos o cobranzas a cuenta (sin imputar); los tramos muestran solo los comprobantes pendientes según su vencimiento.</p>
    </>
  );
}

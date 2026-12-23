import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { hayDemo } from "@/lib/demo";
import { PanelDemo } from "./PanelDemo";
import { PanelViajesEjemplo } from "./PanelViajesEjemplo";
import { hayViajesEjemplo } from "@/lib/viajes/ejemplos";
import { etiquetaVersion } from "@/lib/version";
import { Encabezado } from "@/components/ui";

export const metadata = { title: "Configuración" };

export default async function Configuracion() {
  const u = await requerirPermisoPagina("configuracion.ver");
  const items = [
    { href: "/estados-equipo", titulo: "Estados de equipo", desc: "Disponible, En viaje, Mantenimiento… y cuáles cuentan como días parado." },
    { href: "/tipos-equipo", titulo: "Tipos de equipo", desc: "Tipos de camión, acoplado y maquinaria." },
    { href: "/zonas", titulo: "Zonas", desc: "Local, regional, larga distancia; km máximos y zonas que requieren retorno." },
    { href: "/productos-carga", titulo: "Productos transportados", desc: "Soja, maíz, fertilizante…" },
    { href: "/parametros", titulo: "Parámetros", desc: "Umbrales de alertas (tolerancia de km, días parado…)." },
    { href: "/cotizaciones", titulo: "Cotizaciones", desc: "Dólar, dólar divisa, pizarra de Rosario e índice novillo por día: traer de internet o cargar a mano." },
    { href: "/razones-sociales", titulo: "Razones sociales", desc: "A quién se imputan los contratos de los campos y los gastos agrícolas (Campo Fértil SRL y otras)." },
    { href: "/cultivos", titulo: "Cultivos", desc: "Soja, maíz, trigo… y su producto de transporte equivalente." },
    { href: "/tipos-labor", titulo: "Tipos de labor", desc: "Siembra, pulverización, fertilización…" },
    { href: "/categorias-gasto", titulo: "Categorías de gasto agrícola", desc: "Alquiler, seguros, asesoramiento…" },
    { href: "/depositos", titulo: "Depósitos", desc: "Lugares donde se guarda el stock, con su talonario de remito interno." },
    { href: "/centros-costo", titulo: "Centros de costo", desc: "Para imputar compras, facturas de proveedores y gastos de caja." },
    { href: "/cuentas-tesoreria", titulo: "Cajas y bancos", desc: "Cuentas donde entran las cobranzas y salen los pagos." },
    { href: "/reglas-comision-agricola", titulo: "Reglas de comisión agrícola", desc: "Escalas por rendimiento." },
    { href: "/configuracion/talonarios", titulo: "Talonarios", desc: "Numeración de liquidaciones, adelantos, ajustes, órdenes de pago, órdenes de compra, recibos…" },
    { href: "/configuracion/arca", titulo: "ARCA (carta de porte)", desc: "Conexión con ARCA por razón social para traer los datos de cada CTG en ingresos y egresos de planta." },
    { href: "/configuracion/mail", titulo: "Mail para recordatorios", desc: "Cuenta de correo con la que el sistema manda los avisos del calendario." },
    { href: "/configuracion/backups", titulo: "Backups", desc: "Estado de las copias de seguridad automáticas y manuales." },
    { href: "/auditoria", titulo: "Auditoría", desc: "Quién hizo qué y cuándo (altas, cambios, anulaciones, ingresos)." },
    { href: "/roles", titulo: "Roles y permisos", desc: "Qué puede ver y hacer cada rol." },
  ];
  return (
    <>
      <Encabezado titulo="Configuración" subtitulo={etiquetaVersion()} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((i) => (
          <Link key={i.href} href={i.href} className="tarjeta p-4 hover:border-marca-500">
            <p className="font-medium">{i.titulo}</p>
            <p className="text-sm text-gray-500">{i.desc}</p>
          </Link>
        ))}
      </div>
      <div className="tarjeta mt-5 p-4">
        <p className="font-medium">Planilla de carga (Excel)</p>
        <p className="mb-2 text-sm text-gray-500">Un Excel con una hoja por cada dato a cargar (campos y lotes, clientes, choferes, tractores…), con listas desplegables y las fichas incompletas, para que la empresa lo complete. Después se sube el mismo archivo en cada Importar.</p>
        <a className="btn-secundario" href="/api/planilla-carga">Descargar planilla de carga</a>
      </div>
      {tienePermiso(u, "configuracion.configurar") && <PanelViajesEjemplo hay={await hayViajesEjemplo()} />}
      {tienePermiso(u, "configuracion.configurar") && <PanelDemo hayDemo={await hayDemo()} />}
    </>
  );
}

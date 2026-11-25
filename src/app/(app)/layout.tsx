import Link from "next/link";
import { after } from "next/server";
import { actualizarCotizaciones } from "@/lib/cotizaciones";
import { requerirUsuario, tienePermiso } from "@/lib/auth";
import { NAVEGACION, PROXIMAMENTE } from "@/lib/nav";
import { etiquetaVersion, esProduccion } from "@/lib/version";
import { Sidebar } from "@/components/Sidebar";
import { TamanoLetra } from "@/components/TamanoLetra";
import { logout } from "../login/acciones";
import { AvisoActualizacion } from "@/components/AvisoActualizacion";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requerirUsuario();
  // FB-176: las cotizaciones (dólar, divisa BNA, pizarra) se traen solas al usar el sistema, como mucho cada 6 horas.
  // El divisa del Banco Nación no tiene historial: si un día nadie lo trae, ese día falta.
  after(() => actualizarCotizaciones().catch(() => null));
  // "Mis viajes" es la vista del chofer: no se muestra a quien ya gestiona todos los viajes.
  // FB-239: lo mismo con «Parte de hacienda», la vista del encargado de campo: no para quien ve todos los partes.
  const visible = (permiso: string | string[]) => tienePermiso(u, permiso) && !(permiso === "chofer_app.ver" && tienePermiso(u, "viajes.ver")) && !(permiso === "partes_hacienda.crear" && tienePermiso(u, "partes_hacienda.ver"));
  const grupos = NAVEGACION.map((g) => ({ ...g, items: g.items.filter((i) => visible(i.permiso)) })).filter((g) => g.items.length);
  return (
    <div className="min-h-screen">
      {/* Menú oculto recordado (FB-068): se aplica antes de dibujar la página para que no parpadee */}
      <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('menu-oculto')==='1')document.documentElement.dataset.menu='oculto'}catch(e){}" }} />
      <Sidebar grupos={grupos} version={etiquetaVersion()} proximamente={PROXIMAMENTE} />
      <div className="contenido-app md:pl-60">
        <header className="encabezado-app sticky top-0 z-20 flex h-14 items-center justify-end gap-3 border-b border-gray-200 bg-white/90 px-4 backdrop-blur">
          {!esProduccion() && (
            <span className="mr-auto ml-12 rounded-full bg-acento-100 px-2.5 py-0.5 text-xs font-medium text-acento-700 md:ml-0">{etiquetaVersion()}</span>
          )}
          <TamanoLetra />
          <Link href="/mi-cuenta" className="rounded-md px-1.5 py-1 text-right text-sm leading-tight hover:bg-gray-100" title="Mi cuenta: contraseña y sesiones">
            <div className="font-medium">{u.nombre}</div>
            <div className="text-xs text-gray-500">{u.rolNombre}</div>
          </Link>
          <form action={logout}>
            <button className="btn-secundario !px-2.5 !py-1.5 text-xs">Salir</button>
          </form>
        </header>
        <AvisoActualizacion />
        {/* FB-169: todo el ancho de la pantalla (más columnas a la vista) */}
        <main className="w-full p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}

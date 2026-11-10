"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { GrupoNav } from "@/lib/nav";

export function Sidebar({ grupos, version, proximamente }: { grupos: GrupoNav[]; version: string; proximamente: string[] }) {
  const path = usePathname();
  const [abierto, setAbierto] = useState(false);
  const coincide = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
  // Se marca solo el ítem más específico (ej. /flota/combustible y no también /flota).
  const items = grupos.flatMap((g) => g.items);
  const masLargo = items.map((i) => i.href).filter(coincide).sort((a, b) => b.length - a.length)[0]
    ?? items.find((i) => i.tambien?.some(coincide))?.href;
  const activo = (href: string) => href === masLargo;

  // Secciones plegables (FB-025): se recuerdan en este navegador. «Contraer todo» también pliega la sección de la
  // pantalla actual (FB-050); si queda plegada, su título se resalta para saber dónde se está.
  const titulos = grupos.map((g) => g.titulo).filter(Boolean);
  const [cerrados, setCerrados] = useState<Set<string>>(new Set());
  useEffect(() => {
    try { const g = JSON.parse(localStorage.getItem("menu-secciones-cerradas") ?? "[]"); if (Array.isArray(g)) setCerrados(new Set(g.filter((x) => typeof x === "string"))); } catch { /* sin almacenamiento: todo abierto */ }
  }, []);
  const guardar = (n: Set<string>) => { setCerrados(n); try { localStorage.setItem("menu-secciones-cerradas", JSON.stringify([...n])); } catch { /* sin almacenamiento */ } };
  const alternar = (t: string) => { const n = new Set(cerrados); if (n.has(t)) n.delete(t); else n.add(t); guardar(n); };
  const todoCerrado = titulos.length > 0 && titulos.every((t) => cerrados.has(t));
  const tieneActivo = (g: GrupoNav) => g.items.some((i) => activo(i.href));

  // Menú lateral contraíble en computadora (FB-068): se oculta para ganar espacio y se vuelve a abrir con ☰.
  // Se recuerda en este navegador; el atributo en <html> lo aplica el script del layout antes de dibujar (sin parpadeo).
  const ocultarMenu = (si: boolean) => {
    if (si) document.documentElement.dataset.menu = "oculto"; else delete document.documentElement.dataset.menu;
    try { localStorage.setItem("menu-oculto", si ? "1" : "0"); } catch { /* sin almacenamiento */ }
  };
  const abrirMenu = () => { if (window.matchMedia("(min-width: 768px)").matches) ocultarMenu(false); else setAbierto(true); };

  const contenido = (
    <nav className="flex h-full flex-col">
      <div className="relative px-5 pb-3 pt-5">
        <button type="button" onClick={() => ocultarMenu(true)} className="absolute right-2 top-2 hidden rounded p-1.5 text-marca-100/80 hover:bg-white/10 hover:text-white md:block" title="Ocultar el menú" aria-label="Ocultar el menú">
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor"><path d="M12.7 4.3a1 1 0 010 1.4L8.4 10l4.3 4.3a1 1 0 01-1.4 1.4l-5-5a1 1 0 010-1.4l5-5a1 1 0 011.4 0z" /></svg>
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/marca/logo-blanco.png?v=${process.env.NEXT_PUBLIC_APP_VERSION ?? ""}`} alt="Campo Fértil" className="mx-auto h-auto w-36" />
        <p className="mt-2 text-center font-titulo text-xs uppercase tracking-[0.25em] text-acento-400">Sistema de gestión</p>
      </div>
      {titulos.length > 1 && (
        <div className="flex justify-end px-3 pb-1">
          <button type="button" onClick={() => guardar(todoCerrado ? new Set() : new Set(titulos))} className="rounded px-1.5 py-0.5 text-xs text-marca-100/80 hover:bg-white/10 hover:text-white">
            {todoCerrado ? "Expandir todo" : "Contraer todo"}
          </button>
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {grupos.map((g) => {
          const abiertoGrupo = !g.titulo || !cerrados.has(g.titulo);
          return (
          <div key={g.titulo || "inicio"} className="mb-2">
            {g.titulo && (
              <button type="button" onClick={() => alternar(g.titulo)} aria-expanded={abiertoGrupo} className={`flex w-full items-center justify-between rounded px-3 pb-1 pt-2 text-left font-titulo text-xs font-semibold uppercase tracking-widest hover:text-white ${!abiertoGrupo && tieneActivo(g) ? "text-acento-400" : "text-marca-300"}`}>
                <span>{g.titulo}</span>
                <svg aria-hidden="true" viewBox="0 0 20 20" className={`h-3.5 w-3.5 transition-transform ${abiertoGrupo ? "rotate-90" : ""}`} fill="currentColor"><path d="M7 5l6 5-6 5V5z" /></svg>
              </button>
            )}
            {abiertoGrupo && g.items.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                onClick={() => setAbierto(false)}
                className={`block rounded-md border-l-[3px] px-3 py-2 text-sm font-medium leading-snug ${activo(i.href) ? "border-acento-500 bg-white/10 text-white" : "border-transparent text-marca-50/90 hover:bg-white/10 hover:text-white"}`}
              >
                {i.etiqueta}
              </Link>
            ))}
          </div>
          );
        })}
        <details className="mt-4 px-3 text-xs text-marca-100/80">
          <summary className="cursor-pointer">Próximas etapas</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">{proximamente.map((p) => <li key={p}>{p}</li>)}</ul>
        </details>
      </div>
      <div className="border-t border-white/10 px-4 py-3 text-xs text-marca-100/80">{version}</div>
    </nav>
  );

  return (
    <>
      <button className="boton-menu fixed left-3 top-3 z-40 rounded-md bg-marca-700 p-2 text-white shadow md:hidden" onClick={abrirMenu} aria-label="Abrir menú" title="Mostrar el menú"><svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor"><path d="M3 5h14v2H3zM3 9h14v2H3zM3 13h14v2H3z" /></svg></button>
      <aside className="menu-lateral fixed inset-y-0 left-0 z-30 hidden w-60 bg-marca-900 md:block">{contenido}</aside>
      {abierto && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setAbierto(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-marca-900 shadow-xl">{contenido}</aside>
        </div>
      )}
    </>
  );
}

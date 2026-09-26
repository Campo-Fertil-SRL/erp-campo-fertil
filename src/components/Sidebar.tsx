"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { GrupoNav } from "@/lib/nav";

export function Sidebar({ grupos, version, proximamente }: { grupos: GrupoNav[]; version: string; proximamente: string[] }) {
  const path = usePathname();
  const [abierto, setAbierto] = useState(false);
  const coincide = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
  // Se marca solo el ítem más específico (ej. /flota/combustible y no también /flota).
  const masLargo = grupos.flatMap((g) => g.items.map((i) => i.href)).filter(coincide).sort((a, b) => b.length - a.length)[0];
  const activo = (href: string) => href === masLargo;

  const contenido = (
    <nav className="flex h-full flex-col">
      <div className="px-5 pb-3 pt-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/marca/logo-blanco.png" alt="Campo Fértil" className="mx-auto h-auto w-36" />
        <p className="mt-2 text-center font-titulo text-[11px] uppercase tracking-[0.25em] text-acento-400">Sistema de gestión</p>
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {grupos.map((g) => (
          <div key={g.titulo || "inicio"} className="mb-3">
            {g.titulo && <p className="px-3 pb-1 pt-2 font-titulo text-xs font-semibold uppercase tracking-widest text-marca-300">{g.titulo}</p>}
            {g.items.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                onClick={() => setAbierto(false)}
                className={`block rounded-md border-l-[3px] px-3 py-1.5 text-sm ${activo(i.href) ? "border-acento-500 bg-white/10 font-medium text-white" : "border-transparent text-marca-50/80 hover:bg-white/10 hover:text-white"}`}
              >
                {i.etiqueta}
              </Link>
            ))}
          </div>
        ))}
        <details className="mt-4 px-3 text-xs text-marca-100/60">
          <summary className="cursor-pointer">Próximas etapas</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">{proximamente.map((p) => <li key={p}>{p}</li>)}</ul>
        </details>
      </div>
      <div className="border-t border-white/10 px-4 py-3 text-[11px] text-marca-100/70">{version}</div>
    </nav>
  );

  return (
    <>
      <button className="fixed left-3 top-3 z-40 rounded-md bg-marca-700 p-2 text-white shadow md:hidden" onClick={() => setAbierto(true)} aria-label="Abrir menú">☰</button>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 bg-marca-900 md:block">{contenido}</aside>
      {abierto && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setAbierto(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-marca-900 shadow-xl">{contenido}</aside>
        </div>
      )}
    </>
  );
}

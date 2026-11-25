"use client";
// FB-286: cartel de «el sistema se va a actualizar» con cuenta regresiva. Cada 30 s consulta si hay un aviso (y así la
// sesión figura como abierta en Auditoría → Conectados). A la hora, si el aviso cierra sesiones, lleva al ingreso.
import { useEffect, useRef, useState } from "react";

type Aviso = { id: number; mensaje: string; hora: string; cerrar: boolean; soyQuienAvisa: boolean; ahora: string };

export function AvisoActualizacion() {
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [resta, setResta] = useState<number | null>(null);
  const desfase = useRef(0); // diferencia entre el reloj del servidor y el de la PC
  const ultimo = useRef<Aviso | null>(null);
  useEffect(() => {
    let vivo = true;
    const consultar = async () => {
      const r = await fetch("/api/aviso", { cache: "no-store" }).then((x) => (x.status === 401 ? { sesion: false, aviso: null } : x.ok ? (x.json() as Promise<{ sesion: boolean; aviso: Aviso | null }>) : null)).catch(() => null);
      if (!vivo || !r) return;
      if (!r.sesion) { window.location.href = ultimo.current?.cerrar ? "/login?actualizacion=1" : "/login"; return; }
      if (r.aviso) ultimo.current = r.aviso;
      if (r.aviso) desfase.current = new Date(r.aviso.ahora).getTime() - Date.now();
      setAviso(r.aviso);
    };
    consultar();
    const t = setInterval(consultar, 30000);
    const alVolver = () => { if (document.visibilityState === "visible") consultar(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => { vivo = false; clearInterval(t); document.removeEventListener("visibilitychange", alVolver); };
  }, []);
  useEffect(() => {
    if (!aviso) { setResta(null); return; }
    const tic = () => {
      const s = Math.max(0, Math.round((new Date(aviso.hora).getTime() - (Date.now() + desfase.current)) / 1000));
      setResta(s);
      if (s === 0 && aviso.cerrar && !aviso.soyQuienAvisa) setTimeout(() => { window.location.href = "/login?actualizacion=1"; }, 1500);
    };
    tic();
    const t = setInterval(tic, 1000);
    return () => clearInterval(t);
  }, [aviso]);
  if (!aviso || resta === null) return null;
  const mm = `${Math.floor(resta / 60)}:${String(resta % 60).padStart(2, "0")}`;
  return (
    <div role="alert" className="sticky top-14 z-30 border-b border-amber-300 bg-amber-100 px-4 py-2.5 text-sm text-amber-900 shadow-sm">
      <p className="font-semibold">⚠ {aviso.mensaje} {resta > 0 ? <>en <span className="tabular-nums">{mm}</span></> : "ahora"}.</p>
      <p>{aviso.soyQuienAvisa ? "Vos programaste este aviso: tu sesión no se cierra." : aviso.cerrar ? "Guardá lo que estás haciendo: a esa hora se cierra el sistema y vas a tener que volver a ingresar cuando termine la actualización." : "Guardá lo que estás haciendo y cerrá el sistema."}</p>
    </div>
  );
}

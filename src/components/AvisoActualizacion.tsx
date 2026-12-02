"use client";
// FB-286: cartel de «el sistema se va a actualizar» con cuenta regresiva. Cada 30 s consulta si hay un aviso (y así la
// sesión figura como abierta en Auditoría → Conectados). A la hora, si el aviso cierra sesiones, lleva al ingreso.
// FB-315: además del cartel, al llegar el aviso (y otra vez cuando faltan 2 minutos) aparece un mensaje emergente en
// la esquina, tipo WhatsApp, con un sonido; y una notificación del sistema (Windows / celular) si el ERP está en otra
// pestaña o minimizado y la persona activó las notificaciones.
import { useEffect, useRef, useState } from "react";

type Aviso = { id: number; mensaje: string; hora: string; cerrar: boolean; soyQuienAvisa: boolean; ahora: string };

/** «Ding-dong» corto con el sonido del navegador (sin archivos). Si el navegador no deja sonar todavía, no pasa nada. */
function sonar() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    [[880, 0], [660, 0.22]].forEach(([f, t]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.55);
    });
    setTimeout(() => ctx.close().catch(() => null), 1500);
  } catch {}
}

export function AvisoActualizacion() {
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [resta, setResta] = useState<number | null>(null);
  const desfase = useRef(0); // diferencia entre el reloj del servidor y el de la PC
  const ultimo = useRef<Aviso | null>(null);
  const [ventana, setVentana] = useState(false);
  const [permiso, setPermiso] = useState<string>("no");
  const vistos = useRef(new Set<string>()); // «id:etapa» ya mostrados (llegada y 2 minutos)
  useEffect(() => { if (typeof Notification !== "undefined") setPermiso(Notification.permission); }, []);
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
  // Ventana y notificación: al llegar el aviso y cuando faltan 2 minutos (una vez cada una, también entre recargas)
  useEffect(() => {
    if (!aviso || resta === null || aviso.soyQuienAvisa) return;
    const etapa = resta <= 120 ? "2min" : "llegada";
    const clave = `${aviso.id}:${etapa}`;
    let ya = vistos.current.has(clave);
    try { ya = ya || localStorage.getItem(`avisoAct:${clave}`) === "1"; } catch {}
    if (ya) return;
    vistos.current.add(clave);
    try { localStorage.setItem(`avisoAct:${clave}`, "1"); } catch {}
    setVentana(true);
    sonar();
    const cuando = new Date(aviso.hora).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
    if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
      try {
        const n = new Notification("ERP: se va a actualizar el sistema", { body: `${aviso.mensaje} a las ${cuando}. Guardá lo que estás haciendo.`, tag: `aviso-${aviso.id}`, requireInteraction: true });
        n.onclick = () => { window.focus(); n.close(); };
      } catch {}
    }
  }, [aviso, resta]);
  if (!aviso || resta === null) return null;
  const mm = `${Math.floor(resta / 60)}:${String(resta % 60).padStart(2, "0")}`;
  const texto = aviso.soyQuienAvisa ? "Vos programaste este aviso: tu sesión no se cierra." : aviso.cerrar ? "Guardá lo que estás haciendo: a esa hora se cierra el sistema y vas a tener que volver a ingresar cuando termine la actualización." : "Guardá lo que estás haciendo y cerrá el sistema.";
  const pedirPermiso = () => { Notification.requestPermission().then(setPermiso).catch(() => null); };
  return (
    <>
      <div role="alert" className="sticky top-14 z-30 border-b border-amber-300 bg-amber-100 px-4 py-2.5 text-sm text-amber-900 shadow-sm">
        <p className="font-semibold">⚠ {aviso.mensaje} {resta > 0 ? <>en <span className="tabular-nums">{mm}</span></> : "ahora"}.</p>
        <p>{texto}</p>
      </div>
      {ventana && (
        <div className="aviso-act-toast fixed bottom-4 right-4 z-[100] w-[calc(100%-2rem)] max-w-sm rounded-xl border border-amber-300 bg-white p-4 shadow-2xl sm:bottom-6 sm:right-6" role="alertdialog" aria-labelledby="aviso-act-titulo">
          <style>{`@keyframes avisoActEntra{from{transform:translateY(120%);opacity:0}to{transform:none;opacity:1}}.aviso-act-toast{animation:avisoActEntra .35s ease-out}`}</style>
          <div className="flex gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xl" aria-hidden>🔔</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p id="aviso-act-titulo" className="font-semibold text-gray-900">Se va a actualizar el sistema</p>
                <button type="button" className="text-lg leading-none text-gray-400 hover:text-gray-700" aria-label="Cerrar" onClick={() => setVentana(false)}>×</button>
              </div>
              <p className="mt-0.5 text-sm text-gray-800">{aviso.mensaje} {resta > 0 ? <>en <span className="font-semibold tabular-nums">{mm}</span></> : "ahora"}.</p>
              <p className="mt-1 text-xs text-gray-600">{texto}</p>
              {permiso === "default" && <button type="button" className="mt-2 text-xs text-marca-700 underline" onClick={pedirPermiso}>Avisarme también con el sistema minimizado</button>}
              <div className="mt-2 flex justify-end"><button type="button" className="btn-primario px-3 py-1 text-sm" onClick={() => setVentana(false)}>Entendido</button></div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

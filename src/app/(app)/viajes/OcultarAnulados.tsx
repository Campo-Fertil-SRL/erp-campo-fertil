"use client";
// FB-171: tilde para ocultar los viajes anulados; se recuerda en esta computadora (cookie, la lee el servidor).
export function OcultarAnulados({ activo }: { activo: boolean }) {
  return (
    <label className="flex items-center gap-1.5 self-center px-1 text-sm">
      <input type="checkbox" defaultChecked={activo} className="h-4 w-4 accent-marca-600"
        onChange={(e) => { document.cookie = `viajes-sin-anulados=${e.target.checked ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`; window.location.reload(); }} />
      Ocultar anulados
    </label>
  );
}

import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { itemsDelMes, mesValido, porPagar, REPETICIONES, type ItemCalendario } from "@/lib/calendario";
import { leerConfigMail } from "@/lib/mail";
import { Aviso, Encabezado } from "@/components/ui";
import { anularEventoAccion, guardarEventoAccion, marcarPagadoAccion } from "./acciones";
import { DiaDestino, EventoArrastrable } from "./Arrastre";

export const metadata = { title: "Calendario" };
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MSJ: Record<string, string> = { creado: "Evento agregado.", editado: "Evento guardado.", anulado: "Evento eliminado.", pagado: "Marcado como pagado.", pendiente: "Volvió a pendiente de pago." };
const $ = (v: number, m: "ARS" | "USD" = "ARS") => `${m === "USD" ? "US$" : "$"} ${v.toLocaleString("es-AR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const totalTxt = (t: { ars: number; usd: number }) => [t.ars ? $(t.ars) : "", t.usd ? $(t.usd, "USD") : ""].filter(Boolean).join(" + ");

/** Color de cada cosa del calendario: eventos azules; vencimientos ámbar (rojo si ya venció). */
const color = (x: ItemCalendario) => (x.pagado ? "bg-green-50 text-green-900 border-green-200" : x.vencido ? "bg-red-100 text-red-900 border-red-200" : x.importe ? "bg-violet-100 text-violet-900 border-violet-200" : x.tipo === "EVENTO" ? "bg-blue-100 text-blue-900 border-blue-200" : "bg-amber-100 text-amber-900 border-amber-200");

/** FB-295: calendario mensual con los vencimientos del sistema (según los permisos) y los eventos cargados a mano. */
export default async function Calendario({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("calendario.ver");
  const sp = await searchParams;
  const mes = mesValido(sp.mes);
  const [a, m] = mes.split("-").map(Number);
  const hoy = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // hora argentina
  const items = await itemsDelMes(mes, u);
  const porDia = new Map<string, ItemCalendario[]>();
  for (const x of items) porDia.set(x.dia, [...(porDia.get(x.dia) ?? []), x]);
  const dia = sp.dia && sp.dia.startsWith(mes) ? sp.dia : hoy.startsWith(mes) ? hoy : `${mes}-01`;
  const evento = sp.evento && /^\d+$/.test(sp.evento) ? await prisma.eventoCalendario.findFirst({ where: { id: Number(sp.evento), anulado: false } }) : null;
  const puedeCrear = tienePermiso(u, "calendario.crear"), puedeEditar = tienePermiso(u, "calendario.editar"), puedeAnular = tienePermiso(u, "calendario.anular");
  const otroMes = (d: number) => { const x = new Date(Date.UTC(a, m - 1 + d, 1)); return x.toISOString().slice(0, 7); };
  // Grilla: de lunes a domingo, con los días del mes anterior y siguiente para completar las semanas
  const primero = new Date(Date.UTC(a, m - 1, 1));
  const inicio = new Date(primero.getTime() - ((primero.getUTCDay() + 6) % 7) * 86400000);
  const ultimo = new Date(Date.UTC(a, m, 0));
  const semanas = Math.ceil(((ultimo.getTime() - inicio.getTime()) / 86400000 + 1) / 7);
  const celdas = Array.from({ length: semanas * 7 }, (_, i) => new Date(inicio.getTime() + i * 86400000).toISOString().slice(0, 10));
  const delDia = porDia.get(dia) ?? [];
  const fechaLarga = (d: string) => { const x = new Date(`${d}T12:00:00Z`); return `${["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"][x.getUTCDay()]} ${x.getUTCDate()} de ${MESES[x.getUTCMonth()].toLowerCase()}`; };
  const vencidos = items.filter((x) => x.tipo === "VENCIMIENTO" && x.vencido).length;
  const pagarMes = porPagar(items); // FB-296
  const elegido = !!sp.dia && sp.dia.startsWith(mes) ? sp.dia : null; // día tocado en la grilla
  const mailListo = !!(await leerConfigMail()); // FB-297
  // FB-301: a la derecha solo lo pendiente; el alta y la edición en una ventana
  const pendiente = (x: ItemCalendario) => (x.importe ? !x.pagado : x.tipo === "VENCIMIENTO" || x.dia >= hoy);
  const pendientes = (elegido ? delDia : items).filter(pendiente);
  const hechosDia = elegido ? delDia.filter((x) => !pendiente(x)) : [];
  const base = `/calendario?mes=${mes}${elegido ? `&dia=${elegido}` : ""}`;
  const cerrar = `${base}#dia`;
  const abrirForm = evento ? puedeEditar : sp.nuevo === "1" && puedeCrear;
  const corta = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;
  const tarjeta = (x: ItemCalendario, conFecha: boolean) => (
    <div className={`rounded border p-2 text-sm ${color(x)}`}>
      <div className="text-xs opacity-80">{conFecha ? <b>{corta(x.dia)} · </b> : null}{x.origen}{x.hora ? ` · ${x.hora}` : x.tipo === "EVENTO" ? " · todo el día" : ""}{x.pagado ? " · pagado" : x.vencido ? " · venció" : ""}{x.repite ? ` · se repite ${x.repite}` : ""}{x.aviso ? ` · ${x.aviso}` : ""}</div>
      <div className="font-medium">{x.href ? <Link href={x.href} className="underline">{x.titulo}</Link> : x.titulo}</div>
      {x.importe ? <div className="text-base font-semibold tabular-nums">{$(x.importe, x.moneda)}</div> : null}
      {x.detalle && <div className="whitespace-pre-line text-xs">{x.detalle}</div>}
      {x.eventoId && x.importe && puedeEditar ? <form action={marcarPagadoAccion.bind(null, x.eventoId, !x.pagado, x.dia)} className="mt-1 inline-block"><button className="mr-3 text-xs font-medium underline">{x.pagado ? "Volver a pendiente" : "Marcar pagado"}</button></form> : null}
      {x.eventoId && (puedeEditar || puedeAnular) && <Link href={`/calendario?mes=${mes}${elegido ? `&dia=${elegido}` : ""}&evento=${x.eventoId}`} className="mt-1 inline-block text-xs underline">Editar</Link>}
    </div>
  );
  const AVISOS = [[0, "El mismo día"], [1, "1 día antes"], [2, "2 días antes"], [3, "3 días antes"], [5, "5 días antes"], [7, "1 semana antes"], [15, "15 días antes"], [30, "30 días antes"]] as const;

  return (
    <>
      <Encabezado titulo="Calendario" subtitulo="Vencimientos del sistema (de las secciones que podés ver) y eventos cargados a mano">
        <Link href={`/calendario?mes=${otroMes(-1)}`} className="btn-secundario" aria-label="Mes anterior">‹</Link>
        <span className="min-w-40 self-center text-center font-semibold">{MESES[m - 1]} {a}</span>
        <Link href={`/calendario?mes=${otroMes(1)}`} className="btn-secundario" aria-label="Mes siguiente">›</Link>
        <Link href="/calendario" className="btn-secundario">Hoy</Link>
        {puedeCrear && <Link href={`${base}&nuevo=1`} className="btn-primario">+ Nuevo evento</Link>}
      </Encabezado>
      {sp.ok && MSJ[sp.ok] && <Aviso>{MSJ[sp.ok]}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs text-gray-600">
        <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm border border-blue-200 bg-blue-100" /> Evento</span>
        <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm border border-amber-200 bg-amber-100" /> Vencimiento</span>
        <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm border border-violet-200 bg-violet-100" /> Pago pendiente</span>
        <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm border border-green-200 bg-green-50" /> Pagado</span>
        <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm border border-red-200 bg-red-100" /> Ya venció</span>
        {pagarMes.cantidad > 0 && <span className="rounded-md bg-violet-100 px-2 py-1 text-sm font-semibold text-violet-900">Por pagar en el mes: {totalTxt(pagarMes)}</span>}
        <span className="ml-auto">{items.filter((x) => x.tipo === "EVENTO").length} evento(s) · {items.filter((x) => x.tipo === "VENCIMIENTO").length} vencimiento(s){vencidos ? ` (${vencidos} ya vencido${vencidos > 1 ? "s" : ""})` : ""}</span>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_22rem]">
        <div className="tarjeta overflow-hidden p-0">
          <div className="grid grid-cols-7 border-b border-gray-200 bg-gray-50 text-center text-xs font-semibold uppercase text-gray-600">{DIAS.map((d) => <div key={d} className="py-2">{d}</div>)}</div>
          <div className="grid grid-cols-7">
            {celdas.map((d) => {
              const xs = porDia.get(d) ?? [];
              const fuera = !d.startsWith(mes);
              return (
                <DiaDestino key={d} fecha={d}>
                <Link draggable={false} href={`/calendario?mes=${d.slice(0, 7)}&dia=${d}#dia`} className={`block h-full min-h-24 border-b border-r border-gray-100 p-1 text-left align-top hover:bg-marca-50 sm:min-h-28 ${fuera ? "bg-gray-50/60 text-gray-400" : ""} ${d === dia ? "ring-2 ring-inset ring-marca-500" : ""}`}>
                  <div className="mb-1 flex items-start justify-between gap-1">
                    <span className={`text-xs font-semibold ${d === hoy ? "inline-flex h-6 w-6 items-center justify-center rounded-full bg-marca-700 text-white" : ""}`}>{Number(d.slice(8))}</span>
                    {porPagar(xs).cantidad > 0 && <span className="truncate text-[11px] font-semibold text-violet-800" title="Por pagar ese día">{totalTxt(porPagar(xs))}</span>}
                  </div>
                  <div className="space-y-0.5">
                    {xs.slice(0, 3).map((x, i) => {
                      const clase = `truncate rounded border px-1 text-[11px] leading-4 ${color(x)} ${x.pagado ? "line-through" : ""}`;
                      const titulo = `${x.origen}: ${x.titulo}${x.importe ? ` · ${$(x.importe, x.moneda)}` : ""}`;
                      const texto = <>{x.hora ? `${x.hora} ` : ""}{x.titulo}</>;
                      // FB-302: los eventos cargados a mano (que no se repiten) se pueden arrastrar a otro día
                      return x.eventoId && !x.repite && puedeEditar ? <EventoArrastrable key={i} id={x.eventoId} className={clase} title={titulo}>{texto}</EventoArrastrable> : <div key={i} className={clase} title={titulo}>{texto}</div>;
                    })}
                    {xs.length > 3 && <div className="text-[11px] text-gray-500">+{xs.length - 3} más</div>}
                  </div>
                </Link>
                </DiaDestino>
              );
            })}
          </div>
        </div>

        <aside id="dia" className="scroll-mt-20 space-y-4">
          {/* Derecha: solo lo pendiente (pagos sin pagar, vencimientos y eventos que todavía no pasaron); del día elegido o de todo el mes */}
          <section className="tarjeta p-4">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h2 className="font-semibold">{elegido ? `Pendiente · ${fechaLarga(dia)}` : `Pendiente en ${MESES[m - 1].toLowerCase()}`}</h2>
              {elegido && <Link href={`/calendario?mes=${mes}`} className="whitespace-nowrap text-xs text-marca-700 underline">Ver todo el mes</Link>}
            </div>
            {porPagar(pendientes).cantidad > 0 && <p className="mb-2 rounded-md bg-violet-100 px-2 py-1.5 text-sm text-violet-900">Por pagar: <b>{totalTxt(porPagar(pendientes))}</b> ({porPagar(pendientes).cantidad} pago{porPagar(pendientes).cantidad > 1 ? "s" : ""})</p>}
            {!pendientes.length ? <p className="text-sm text-gray-500">{elegido ? "No hay nada pendiente este día." : "No hay nada pendiente este mes."}</p> : (
              <ul className="space-y-2">{pendientes.map((x, i) => <li key={i}>{tarjeta(x, !elegido)}</li>)}</ul>
            )}
            {elegido && hechosDia.length > 0 && (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-gray-600">Ya pagado o pasado este día ({hechosDia.length})</summary>
                <ul className="mt-2 space-y-2">{hechosDia.map((x, i) => <li key={i}>{tarjeta(x, false)}</li>)}</ul>
              </details>
            )}
          </section>
        </aside>
      </div>
          {abrirForm && (
            <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={evento ? "Editar evento" : "Nuevo evento"}>
            <Link href={cerrar} className="fixed inset-0 cursor-default" aria-label="Cerrar" tabIndex={-1} />
            <section className="tarjeta relative w-full max-w-lg p-5 shadow-xl">
              <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-semibold">{evento ? "Editar evento" : "Nuevo evento"}</h2><Link href={cerrar} className="text-2xl leading-none text-gray-500 hover:text-gray-800" aria-label="Cerrar">×</Link></div>
              <form action={guardarEventoAccion} className="space-y-2">
                {evento && <input type="hidden" name="id" value={evento.id} />}
                <div className="flex gap-2">
                  <label className="block flex-1"><span className="etiqueta">Fecha</span><input type="date" name="fecha" defaultValue={evento ? evento.fecha.toISOString().slice(0, 10) : dia} className="input" required /></label>
                  <label className="block w-28"><span className="etiqueta">Hora</span><input type="time" name="hora" defaultValue={evento?.hora ?? ""} className="input" /></label>
                </div>
                <label className="block"><span className="etiqueta">Qué es</span><input name="titulo" defaultValue={evento?.titulo ?? ""} maxLength={120} className="input" placeholder="Ej. Reunión con el contador" required /></label>
                {/* FB-296: si es un pago, el importe (así se ve cuánto hay por pagar cada día) */}
                <div className="flex gap-2">
                  <label className="block flex-1"><span className="etiqueta">Importe, si es un pago (opcional)</span><input name="importe" inputMode="decimal" defaultValue={evento?.importe ? Number(evento.importe).toLocaleString("es-AR", { maximumFractionDigits: 2 }) : ""} className="input text-right" placeholder="Ej. 1.250.000" /></label>
                  <label className="block w-24"><span className="etiqueta">Moneda</span><select name="moneda" defaultValue={evento?.moneda ?? "ARS"} className="input"><option value="ARS">$</option><option value="USD">US$</option></select></label>
                </div>
                {/* FB-297: repetición y aviso por mail */}
                <div className="flex gap-2">
                  <label className="block flex-1"><span className="etiqueta">Se repite</span><select name="repetir" defaultValue={evento?.repetir ?? ""} className="input"><option value="">No se repite</option>{Object.entries(REPETICIONES).map(([k, t]) => <option key={k} value={k}>{t[0].toUpperCase() + t.slice(1)}</option>)}</select></label>
                  <label className="block w-40"><span className="etiqueta">Hasta (opcional)</span><input type="date" name="repetirHasta" defaultValue={evento?.repetirHasta ? evento.repetirHasta.toISOString().slice(0, 10) : ""} className="input" /></label>
                </div>
                <label className="block"><span className="etiqueta">Aviso por mail</span><select name="avisoDias" defaultValue={evento?.avisoDias ?? ""} className="input"><option value="">Sin aviso</option>{AVISOS.map(([d, t]) => <option key={d} value={d}>{t}</option>)}</select></label>
                <label className="block"><span className="etiqueta">Mandar el aviso a (separados por coma)</span><input name="avisoEmails" defaultValue={evento?.avisoEmails ?? u.email} className="input" placeholder="mail@ejemplo.com, otro@ejemplo.com" /></label>
                {!mailListo && <p className="text-xs text-amber-800">Para que salgan los avisos, primero hay que cargar la cuenta de mail en Configuración → Mail.</p>}
                {evento?.importe && !evento.repetir && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="pagado" value="1" defaultChecked={evento.pagado} className="h-4 w-4 accent-marca-600" /> Ya está pagado</label>}
                <label className="block"><span className="etiqueta">Detalle (opcional)</span><textarea name="descripcion" defaultValue={evento?.descripcion ?? ""} rows={3} className="input" /></label>
                <div className="flex flex-wrap gap-2">
                  <button className="btn-primario">{evento ? "Guardar" : "Agregar"}</button>
                  <Link href={cerrar} className="btn-secundario">Cancelar</Link>
                </div>
                <p className="text-xs text-gray-500">Sin hora = todo el día. Con importe queda como pago pendiente hasta que lo marques pagado (si se repite, cada fecha se marca por separado). Lo ven todos los que tienen el calendario.</p>
              </form>
              {evento && puedeAnular && (
                <form action={anularEventoAccion.bind(null, evento.id)} className="mt-3 border-t border-gray-100 pt-3">
                  <button className="text-sm text-red-700 hover:underline">Eliminar este evento</button>
                </form>
              )}
            </section>
            </div>
          )}
    </>
  );
}

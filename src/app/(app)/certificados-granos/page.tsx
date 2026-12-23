// FB-469: pestaña «Certificados de granos»: los emitidos desde el sistema (PDF, calidad, anulación).
import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado } from "@/components/ui";
import { fecha } from "@/lib/formato";
import { ambienteArca, soloDigitos } from "@/lib/arca/config";
import { ESTADOS_CERTIFICADO, GRADOS, TIPOS_CERTIFICADO } from "@/lib/arca/certificacion";
import { granosLpg } from "@/lib/arca/wslpg";
import { anularAccion, calidadAccion } from "./acciones";
import { PestanasCertificados } from "./Pestanas";

export const metadata = { title: "Certificados de granos" };
const kg = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("es-AR")} kg`);

export default async function CertificadosGranos({ searchParams }: { searchParams: Promise<{ aviso?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const puedeEditar = tienePermiso(u, "planta.editar"), puedeAnular = tienePermiso(u, "planta.anular");
  const amb = ambienteArca();
  const lista = await prisma.certificadoGrano.findMany({ orderBy: { id: "desc" }, take: 200 });
  const [clientes, razones] = await Promise.all([
    prisma.cliente.findMany({ where: { cuit: { not: null } }, select: { cuit: true, razonSocial: true } }),
    prisma.razonSocial.findMany({ select: { id: true, nombre: true } }),
  ]);
  const granos = lista[0] ? await granosLpg(lista[0].cuitDepositario).catch(() => []) : [];
  const nombreCuit = (c: string | null) => (c ? clientes.find((x) => soloDigitos(x.cuit) === c)?.razonSocial ?? c : "—");
  return (
    <>
      <Encabezado titulo="Certificados de granos" subtitulo="Certificados de depósito, retiros, transferencias y preexistentes emitidos en ARCA desde el sistema" />
      <PestanasCertificados activa="emitidos" />
      {sp.aviso && <Aviso>{sp.aviso}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {lista.length === 0 ? <p className="certificados-vacio tarjeta">Todavía no se emitió ningún certificado desde el sistema. Empezá por <Link className="underline" href="/certificados-granos/deposito">Depósito</Link>.</p> : (
        <ul className="certificados-lista">
          {lista.map((p) => {
            const activo = p.estado === "AC";
            return (
              <li key={p.id} className={`certificados-item${["AN", "ERROR"].includes(p.estado) ? " certificados-item--inactivo" : ""}`}>
                <div className="certificados-item__cabecera">
                  <span className="certificados-item__coe">{p.coe ? `COE ${p.coe}` : `N° ${p.ptoEmision}-${p.nroOrden}`}</span>
                  <span className="certificados-item__marca">{TIPOS_CERTIFICADO[p.tipo] ?? p.tipo} · {ESTADOS_CERTIFICADO[p.estado] ?? p.estado}{p.ambiente !== amb ? " · PRUEBA" : ""}</span>
                </div>
                <span>{fecha(p.creadoEn)} · {razones.find((r) => r.id === p.razonSocialId)?.nombre ?? p.cuitDepositario} · dueño {nombreCuit(p.cuitDepositante)} · {granos.find((g) => g.codigo === String(p.codGrano))?.descripcion ?? `grano ${p.codGrano}`} {p.campania} · {kg(p.kg)}{p.coeOrigen && ` · desde el COE ${p.coeOrigen}`}</span>
                {p.error && !activo && <span className="certificados-ayuda">{p.error}</span>}
                {p.calidadEn && <span className="certificados-ayuda">Calidad informada el {fecha(p.calidadEn)}</span>}
                <span className="certificados-item__enlaces">
                  {p.coe && <a className="certificados-item__enlace" href={`/api/arca/certificado-pdf/${p.id}`} target="_blank" rel="noreferrer">Ver PDF</a>}
                </span>
                {puedeEditar && activo && p.tipo === "P" && (
                  <details><summary className="certificados-item__enlace">{p.calidadEn ? "Corregir la calidad" : "Informar la calidad"}</summary>
                    <form action={calidadAccion.bind(null, p.id)} className="certificados-form">
                      <div className="certificados-grilla">
                        <label><span className="etiqueta">N° de análisis de la muestra</span><input name="cal_analisis" inputMode="numeric" className="input" required /></label>
                        <label><span className="etiqueta">N° de boletín</span><input name="cal_boletin" inputMode="numeric" className="input" required /></label>
                        <label><span className="etiqueta">Grado</span><select name="cal_grado" className="input" defaultValue=""><option value="">—</option>{GRADOS.map((g) => <option key={g} value={g}>{g}</option>)}</select></label>
                        <label><span className="etiqueta">Valor de grado (con FG, F1, F2, F3)</span><input name="cal_valorGrado" inputMode="decimal" className="input" /></label>
                        <label><span className="etiqueta">Factor</span><input name="cal_factor" inputMode="decimal" className="input" /></label>
                        <label><span className="etiqueta">Contenido proteico %</span><input name="cal_proteina" inputMode="decimal" className="input" /></label>
                      </div>
                      <div className="certificados-acciones"><button className="btn-secundario">Informar en ARCA</button></div>
                    </form>
                  </details>
                )}
                {puedeAnular && p.estado === "AC" && <form action={anularAccion.bind(null, p.id, "solicitar")}><button className="btn-peligro">Solicitar anulación en ARCA</button></form>}
                {puedeAnular && p.estado === "PA" && <form action={anularAccion.bind(null, p.id, "confirmar")}><button className="btn-peligro">Confirmar la anulación en ARCA</button></form>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

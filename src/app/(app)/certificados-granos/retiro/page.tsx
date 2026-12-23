// FB-469: retiro o transferencia: sale de un certificado de depósito con saldo del dueño del grano.
import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { Aviso, Encabezado } from "@/components/ui";
import { certificadosConSaldo, type CertificadoConSaldo } from "@/lib/arca/wslpg";
import { PestanasCertificados } from "../Pestanas";
import { FiltroCertificado } from "../Filtro";
import { FormEmitir } from "../FormEmitir";
import { datosFiltro, nombreDe, type Filtro } from "../datos";

export const metadata = { title: "Retiro y transferencia de granos" };
const kg = (n: number) => `${n.toLocaleString("es-AR")} kg`;

export default async function RetiroTransferencia({ searchParams }: { searchParams: Promise<Partial<Filtro>> }) {
  await requerirPermisoPagina("planta.editar");
  const { deps, rs, conocidos, granos, f, listo } = await datosFiltro(await searchParams);
  let lista: CertificadoConSaldo[] = [], fallo = "";
  if (listo && rs) {
    try { lista = await certificadosConSaldo(rs.cuit, { cuitDepositante: f.dep, codGrano: Number(f.grano), campania: Number(f.campania) }); } catch (e) { fallo = (e as Error).message; }
  }
  return (
    <>
      <Encabezado titulo="Certificados de granos" subtitulo="Retiro (el dueño se lleva el grano) o transferencia (pasa a otro dueño) desde un certificado de depósito con saldo" />
      <PestanasCertificados activa="retiro" />
      {!deps.length && <Aviso tipo="info">Para certificar, conectá una razón social con ARCA en <Link className="underline" href="/configuracion/arca">Configuración → ARCA</Link>.</Aviso>}
      {deps.length > 0 && <FiltroCertificado f={f} deps={deps} conocidos={conocidos} granos={granos} boton="Buscar certificados con saldo" accion="/certificados-granos/retiro" />}
      {fallo && <Aviso tipo="error">{fallo}</Aviso>}
      {listo && !fallo && lista.length === 0 && <p className="certificados-vacio tarjeta">ARCA no tiene certificados de depósito de {nombreDe(conocidos, f.dep)} con saldo para ese grano y campaña.</p>}
      <ul className="certificados-lista">
        {rs && lista.map((c) => (
          <li key={c.coe} className="certificados-item">
            <div className="certificados-item__cabecera"><span className="certificados-item__coe">COE {c.coe}</span><span className="certificados-item__marca">Disponible: {kg(c.kilosDisponibles)}</span></div>
            <span className="certificados-ayuda">Planta {c.nroPlanta ?? "—"} · campaña {c.campania ?? f.campania}</span>
            <FormEmitir boton="Emitir en ARCA" confirmar={`Se emite el retiro o la transferencia desde el certificado ${c.coe}. ¿Emitir?`}>
              <input type="hidden" name="razonSocialId" value={rs.id} /><input type="hidden" name="cuitDepositante" value={f.dep} /><input type="hidden" name="codGrano" value={f.grano} /><input type="hidden" name="campania" value={f.campania} />
              <input type="hidden" name="coeDeposito" value={c.coe} /><input type="hidden" name="kilosDisponibles" value={c.kilosDisponibles} />
              <div className="certificados-grilla">
                <label><span className="etiqueta">Qué es</span><select name="tipo" className="input" defaultValue="R"><option value="R">Retiro (se lleva el grano)</option><option value="T">Transferencia (a otro dueño)</option></select></label>
                <label><span className="etiqueta">Kilos</span><input name="kilos" inputMode="numeric" className="input" required /></label>
                <label><span className="etiqueta">CUIT de quien recibe (obligatorio en la transferencia)</span><input name="cuitReceptor" inputMode="numeric" list="certificados-depositantes" className="input" /></label>
                <label><span className="etiqueta">CTG de la carta de porte del retiro (opcional)</span><input name="ctg" inputMode="numeric" className="input" /></label>
                <label><span className="etiqueta">N° de carta de porte a utilizar (opcional)</span><input name="cartaPorte" className="input" /></label>
                <label><span className="etiqueta">CUIT del corredor (opcional)</span><input name="cuitCorredor" inputMode="numeric" className="input" /></label>
                <label><span className="etiqueta">Datos adicionales (opcional)</span><input name="datosAdicionales" maxLength={400} className="input" /></label>
              </div>
            </FormEmitir>
          </li>
        ))}
      </ul>
    </>
  );
}

// FB-469: certificado preexistente: pasa a electrónico un certificado de depósito en papel (F.1116/A) que todavía tiene grano.
import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { Aviso, Encabezado } from "@/components/ui";
import { PestanasCertificados } from "../Pestanas";
import { FormEmitir } from "../FormEmitir";
import { datosFiltro, type Filtro } from "../datos";

export const metadata = { title: "Certificado preexistente" };

export default async function CertificadoPreexistente({ searchParams }: { searchParams: Promise<Partial<Filtro>> }) {
  await requerirPermisoPagina("planta.editar");
  const { deps, rs, conocidos, granos, f } = await datosFiltro(await searchParams);
  return (
    <>
      <Encabezado titulo="Certificados de granos" subtitulo="Preexistente: un certificado de depósito en papel (F.1116/A) que se pasa a electrónico" />
      <PestanasCertificados activa="preexistente" />
      {!deps.length && <Aviso tipo="info">Para certificar, conectá una razón social con ARCA en <Link className="underline" href="/configuracion/arca">Configuración → ARCA</Link>.</Aviso>}
      {rs && !rs.listo && <Aviso tipo="info">Falta cargar el N° de ingresos brutos y la actividad de depositario de {rs.nombre} en <Link className="underline" href="/configuracion/arca">Configuración → ARCA</Link>.</Aviso>}
      {rs && (
        <FormEmitir boton="Emitir certificado preexistente en ARCA" confirmar="Se emite el certificado preexistente en ARCA. ¿Emitir?" className="certificados-bloque tarjeta">
          <input type="hidden" name="tipo" value="E" />
          <div className="certificados-grilla">
            <label><span className="etiqueta">Certifica (depositario)</span><select name="razonSocialId" defaultValue={f.rs} className="input">{deps.map((d) => <option key={d.id} value={d.id}>{d.nombre} · {d.cuit}</option>)}</select></label>
            <label><span className="etiqueta">Dueño del grano (CUIT)</span><input name="cuitDepositante" list="certificados-depositantes" inputMode="numeric" className="input" required />
              <datalist id="certificados-depositantes">{conocidos.map((c) => <option key={c.cuit} value={c.cuit}>{c.nombre}</option>)}</datalist></label>
            <label><span className="etiqueta">Grano</span>{granos.length ? <select name="codGrano" className="input" required><option value="">Elegí</option>{granos.map((g) => <option key={g.codigo} value={g.codigo}>{g.descripcion}</option>)}</select> : <input name="codGrano" inputMode="numeric" className="input" placeholder="Código de ARCA" required />}</label>
            <label><span className="etiqueta">Campaña (ej. 2526)</span><input name="campania" defaultValue={f.campania} inputMode="numeric" maxLength={4} className="input" required /></label>
            <label><span className="etiqueta">N° de planta</span><input name="nroPlanta" inputMode="numeric" className="input" required /></label>
            <label><span className="etiqueta">Tipo de certificado en papel</span><select name="tipoPreexistente" className="input" defaultValue="1"><option value="1">1 · F.1116/A (depósito)</option><option value="2">2 · F.1116/RT (retiro / transferencia)</option></select></label>
            <label><span className="etiqueta">N° del certificado en papel</span><input name="nroPreexistente" inputMode="numeric" className="input" required /></label>
            <label><span className="etiqueta">CAC del certificado en papel</span><input name="cacPreexistente" inputMode="numeric" className="input" required /></label>
            <label><span className="etiqueta">Fecha de emisión</span><input type="date" name="fechaPreexistente" className="input" required /></label>
            <label><span className="etiqueta">Kilos que quedan</span><input name="kilos" inputMode="decimal" className="input" required /></label>
            <label><span className="etiqueta">CUIT del corredor (opcional)</span><input name="cuitCorredor" inputMode="numeric" className="input" /></label>
            <label><span className="etiqueta">Datos adicionales (opcional)</span><input name="datosAdicionales" maxLength={400} className="input" /></label>
          </div>
          <p className="certificados-ayuda">ARCA acepta los certificados en papel con CAC (o anteriores a la RG 2205) de las últimas 10 campañas.</p>
        </FormEmitir>
      )}
    </>
  );
}

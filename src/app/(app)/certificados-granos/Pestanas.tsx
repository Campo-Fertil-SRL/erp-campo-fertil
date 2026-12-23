// FB-469: las partes de la pestaña «Certificados de granos».
import Link from "next/link";
import "./CertificadosGranos.css";

const ITEMS = [["emitidos", "/certificados-granos", "Emitidos"], ["deposito", "/certificados-granos/deposito", "Depósito"], ["retiro", "/certificados-granos/retiro", "Retiro / transferencia"], ["preexistente", "/certificados-granos/preexistente", "Preexistente (papel)"]] as const;

export function PestanasCertificados({ activa }: { activa: (typeof ITEMS)[number][0] }) {
  return (
    <nav className="certificados-pestanas">
      {ITEMS.map(([k, href, t]) => <Link key={k} href={href} className={`certificados-pestanas__item${activa === k ? " certificados-pestanas__item--activa" : ""}`}>{t}</Link>)}
    </nav>
  );
}

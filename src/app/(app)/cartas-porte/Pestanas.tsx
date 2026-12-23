// FB-467: las dos partes de la pestaña «Cartas de porte».
import Link from "next/link";
import "./CartasPorte.css";

export function PestanasCartasPorte({ activa }: { activa: "emitidas" | "recibidas" }) {
  const item = (k: typeof activa, href: string, texto: string) => (
    <Link href={href} className={`cartas-porte-pestanas__item${activa === k ? " cartas-porte-pestanas__item--activa" : ""}`}>{texto}</Link>
  );
  return (
    <nav className="cartas-porte-pestanas">
      {item("emitidas", "/cartas-porte", "Emitir y emitidas")}
      {item("recibidas", "/cartas-porte/recibidas", "Confirmar las que nos emiten")}
    </nav>
  );
}

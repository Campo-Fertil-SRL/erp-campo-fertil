// FB-285: lector de XML mínimo (sin dependencias) para las respuestas SOAP de ARCA: elementos, texto y CDATA; los
// prefijos de namespace y los atributos se ignoran.
export interface NodoXml { n: string; c: NodoXml[]; t: string }

const ENTIDADES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
export const decodificar = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTIDADES[e] ?? m);
export const escapar = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function leerXml(xml: string): NodoXml {
  const raiz: NodoXml = { n: "#raiz", c: [], t: "" };
  const pila = [raiz];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  const local = (x: string) => x.slice(x.indexOf(":") + 1);
  while ((m = re.exec(xml))) {
    const actual = pila[pila.length - 1];
    if (m[1] !== undefined) actual.t += m[1];
    else if (m[2] !== undefined) { if (pila.length > 1) pila.pop(); }
    else if (m[3] !== undefined) {
      const nodo: NodoXml = { n: local(m[3]), c: [], t: "" };
      actual.c.push(nodo);
      if (!m[5]) pila.push(nodo);
    } else if (m[6] !== undefined) actual.t += decodificar(m[6]);
  }
  return raiz;
}

/** Primer descendiente con ese nombre (búsqueda en profundidad). */
export function buscar(n: NodoXml | undefined, nombre: string): NodoXml | undefined {
  if (!n) return undefined;
  for (const h of n.c) { if (h.n === nombre) return h; const x = buscar(h, nombre); if (x) return x; }
  return undefined;
}
/** Hijos directos con ese nombre. */
export const hijos = (n: NodoXml | undefined, nombre: string) => (n ? n.c.filter((h) => h.n === nombre) : []);
/** Texto de un hijo directo (o descendiente si no hay hijo directo), recortado; null si no está o está vacío. */
export function texto(n: NodoXml | undefined, nombre: string): string | null {
  if (!n) return null;
  const h = n.c.find((x) => x.n === nombre) ?? buscar(n, nombre);
  const t = h?.t.trim();
  return t ? t : null;
}

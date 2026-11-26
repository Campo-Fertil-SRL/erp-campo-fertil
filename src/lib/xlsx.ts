// Generador mínimo de planillas de Excel (.xlsx) sin dependencias externas (FB-023).
// Soporta varias hojas, fila de títulos resaltada y fija, fila de ayuda, anchos de columna,
// listas desplegables (validación de datos) tomadas de una hoja oculta y hojas ocultas.
import { deflateRawSync } from "node:zlib";

export type ValorCelda = string | number | null | undefined;
export interface Hoja {
  nombre: string; // máx. 31 caracteres
  filas: ValorCelda[][];
  titulos?: boolean; // la primera fila es de títulos (negrita, fondo, fija al desplazar)
  ayuda?: boolean; // la segunda fila es de ayuda (gris, itálica)
  anchos?: number[];
  listas?: { columna: number; opciones: string[] }[]; // desplegables por columna (0 = A)
  oculta?: boolean;
  ajustarTexto?: boolean; // texto largo en varias líneas (hoja de instrucciones)
  resaltar?: Set<string>; // celdas "fila,columna" (base 0) en amarillo: datos que faltan
  destacar?: Set<number>; // FB-294: filas (base 0) en negrita con fondo verde claro (ej. el resultado operativo)
}

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colLetra = (i: number) => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

function hojaXml(h: Hoja, listasRef: Map<string, string>): string {
  const filas = h.filas.map((fila, r) => {
    const estiloFila = h.titulos && r === 0 ? 1 : h.ayuda && r === 1 ? 2 : h.ajustarTexto ? 3 : 0;
    const celdas = fila.map((v, c) => {
      const estilo = h.resaltar?.has(`${r},${c}`) ? 4 : h.destacar?.has(r) ? 5 : estiloFila;
      if (v === null || v === undefined || v === "") return estilo ? `<c r="${colLetra(c)}${r + 1}" s="${estilo}"/>` : "";
      const ref = `${colLetra(c)}${r + 1}`;
      return typeof v === "number" && Number.isFinite(v)
        ? `<c r="${ref}"${estilo ? ` s="${estilo}"` : ""}><v>${v}</v></c>`
        : `<c r="${ref}" t="inlineStr"${estilo ? ` s="${estilo}"` : ""}><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
    }).join("");
    return `<row r="${r + 1}">${celdas}</row>`;
  }).join("");
  const vista = h.titulos ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${h.ayuda ? 2 : 1}" topLeftCell="A${h.ayuda ? 3 : 2}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : "";
  const cols = h.anchos?.length ? `<cols>${h.anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
  const desde = (h.titulos ? 1 : 0) + (h.ayuda ? 1 : 0) + 1;
  const validaciones = (h.listas ?? []).filter((l) => l.opciones.length && listasRef.has(`${h.nombre}|${l.columna}`)).map((l) =>
    `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorStyle="warning" errorTitle="Valor fuera de la lista" error="Elegí un valor de la lista (o dejalo así si es nuevo: el ERP avisa al importar)" sqref="${colLetra(l.columna)}${desde}:${colLetra(l.columna)}2000"><formula1>${esc(listasRef.get(`${h.nombre}|${l.columna}`)!)}</formula1></dataValidation>`);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${vista}${cols}<sheetData>${filas}</sheetData>${validaciones.length ? `<dataValidations count="${validaciones.length}">${validaciones.join("")}</dataValidations>` : ""}</worksheet>`;
}

const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF4A7412"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF3B0"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCEBC9"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="3" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

// CRC-32 (el que exige el formato ZIP)
const TABLA = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(b: Buffer) { let c = 0xffffffff; for (const x of b) c = TABLA[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function zip(archivos: { nombre: string; datos: Buffer }[]): Buffer {
  const partes: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const a of archivos) {
    const nombre = Buffer.from(a.nombre, "utf8"), comprimido = deflateRawSync(a.datos), crc = crc32(a.datos);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(0, 10); local.writeUInt32LE(crc, 14); local.writeUInt32LE(comprimido.length, 18); local.writeUInt32LE(a.datos.length, 22);
    local.writeUInt16LE(nombre.length, 26); local.writeUInt16LE(0, 28);
    partes.push(local, nombre, comprimido);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(0, 12); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comprimido.length, 20); c.writeUInt32LE(a.datos.length, 24);
    c.writeUInt16LE(nombre.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, nombre);
    offset += 30 + nombre.length + comprimido.length;
  }
  const dir = Buffer.concat(central);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(archivos.length, 8); fin.writeUInt16LE(archivos.length, 10);
  fin.writeUInt32LE(dir.length, 12); fin.writeUInt32LE(offset, 16);
  return Buffer.concat([...partes, dir, fin]);
}

/** Arma el libro. Las listas desplegables se guardan en una hoja oculta "Listas". */
export function crearXlsx(hojas: Hoja[]): Buffer {
  const listas: string[][] = [];
  const listasRef = new Map<string, string>();
  for (const h of hojas) for (const l of h.listas ?? []) {
    if (!l.opciones.length) continue;
    const col = listas.length;
    listas.push([`${h.nombre} · columna ${colLetra(l.columna)}`, ...l.opciones]);
    listasRef.set(`${h.nombre}|${l.columna}`, `Listas!$${colLetra(col)}$2:$${colLetra(col)}$${l.opciones.length + 1}`);
  }
  const todas = listas.length ? [...hojas, { nombre: "Listas", oculta: true, filas: Array.from({ length: Math.max(...listas.map((l) => l.length)) }, (_, r) => listas.map((l) => l[r] ?? "")) }] : hojas;
  const archivos = [
    { nombre: "[Content_Types].xml", datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${todas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
    { nombre: "_rels/.rels", datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { nombre: "xl/workbook.xml", datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${todas.map((h, i) => `<sheet name="${esc(h.nombre.slice(0, 31))}" sheetId="${i + 1}"${"oculta" in h && h.oculta ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
    { nombre: "xl/_rels/workbook.xml.rels", datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${todas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${todas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { nombre: "xl/styles.xml", datos: ESTILOS },
    ...todas.map((h, i) => ({ nombre: `xl/worksheets/sheet${i + 1}.xml`, datos: hojaXml(h as Hoja, listasRef) })),
  ];
  return zip(archivos.map((a) => ({ nombre: a.nombre, datos: Buffer.from(a.datos, "utf8") })));
}

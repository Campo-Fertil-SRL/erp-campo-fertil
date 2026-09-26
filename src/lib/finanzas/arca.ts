// Facturación electrónica ARCA (ex AFIP) — PREPARADA, NO IMPLEMENTADA.
// Se activa cuando se definan: CUIT emisor, certificado digital y clave (WSAA), punto de venta
// habilitado para Web Services (WSFEv1) y el entorno (homologación/producción).
// Hoy los comprobantes se cargan con el número que devuelve el sistema de ARCA (origen MANUAL);
// al integrar, `autorizar` pedirá el CAE y guardará `cae`, `caeVencimiento` y `origen = "ARCA"`.
// Un comprobante con CAE nunca se anula: se emite una nota de crédito.

export interface SolicitudCae {
  tipo: string; // FACTURA | NOTA_DEBITO | NOTA_CREDITO
  letra: string;
  puntoVenta: number;
  cuitCliente: string | null;
  fecha: Date;
  neto: string;
  iva: { alicuota: string; base: string; importe: string }[];
  otrosTributos: string;
  total: string;
  comprobanteAsociado?: { tipo: string; letra: string; puntoVenta: number; numero: number };
}

export interface RespuestaCae { numero: number; cae: string; caeVencimiento: Date }

export interface EmisorElectronico {
  habilitado(): boolean;
  autorizar(s: SolicitudCae): Promise<RespuestaCae>;
}

/** Emisor por defecto: sin integración (los comprobantes se cargan a mano). */
export const emisorManual: EmisorElectronico = {
  habilitado: () => false,
  autorizar: async () => {
    throw new Error("La facturación electrónica con ARCA todavía no está configurada");
  },
};

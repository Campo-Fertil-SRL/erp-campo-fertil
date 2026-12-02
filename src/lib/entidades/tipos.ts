// Definición declarativa de entidades maestras. Estos objetos son datos
// planos (sin funciones) para poder pasarlos al formulario del navegador y
// validar igual en cliente y servidor.

export type TipoCampo =
  | "texto"
  | "textoLargo"
  | "email"
  | "telefono"
  | "cuit"
  | "patente"
  | "entero"
  | "decimal"
  | "dinero"
  | "porcentaje"
  | "fecha"
  | "opcion"
  | "relacion"
  | "booleano"
  | "escalas";

export interface Opcion {
  valor: string;
  etiqueta: string;
}

export interface Relacion {
  /** Nombre del delegate de Prisma (ej. "campo") */
  modelo: string;
  /** Nombre de la relación en el modelo de origen (para `include`) */
  include: string;
  /** Campos que forman la etiqueta visible */
  etiqueta: string[];
  where?: Record<string, unknown>;
  orderBy?: Record<string, "asc" | "desc">;
  /** Relaciones anidadas para la etiqueta (ej. { campo: true } para mostrar "campo.nombre") */
  incluir?: Record<string, true>;
}

export interface CampoDef {
  nombre: string;
  etiqueta: string;
  tipo: TipoCampo;
  requerido?: boolean;
  /** Valor que se guarda si el campo queda vacío (columnas que en la base no admiten vacío y tienen un valor por defecto) */
  siVacio?: string;
  opciones?: Opcion[];
  relacion?: Relacion;
  min?: number;
  max?: number;
  maxLargo?: number;
  ayuda?: string;
  placeholder?: string;
  seccion?: string;
  /** No editable desde el formulario al editar (ej. estado de equipo: se cambia con historial) */
  soloAlta?: boolean;
  /** Lo asigna el sistema (ej. N° de chofer, FB-129): se muestra pero no se carga ni se importa */
  soloLectura?: boolean;
  /** Ocupa el ancho completo en el formulario */
  ancho?: boolean;
  /** FB-313: no puede haber dos registros con el mismo valor (el texto es el aviso, ej. «Ya hay un chofer con este CUIL») */
  unico?: string;
}

export interface EntidadDef {
  slug: string; // URL: /clientes
  titulo: string;
  singular: string;
  genero: "m" | "f";
  modelo: string; // delegate Prisma
  permiso: string; // prefijo de permiso: clientes.ver, clientes.crear...
  campos: CampoDef[];
  columnas: string[];
  busqueda: string[];
  orden: Record<string, "asc" | "desc">;
  /** Filtro fijo (ej. categoría de equipo) */
  filtroBase?: Record<string, unknown>;
  /** Datos que se agregan siempre al crear (ej. categoría de equipo) */
  datosFijos?: Record<string, unknown>;
  /** Campo de fecha por el que el listado se puede filtrar «desde / hasta» (FB-152) */
  filtroFecha?: string;
  /** Campos que forman el nombre visible del registro */
  etiqueta: string[];
  descripcion?: string;
  /** No se dan de alta a mano ni se importan: se generan desde otro módulo (FB-201: cosechas desde los ingresos a planta). */
  sinAlta?: boolean;
  /**
   * Ficha completa: campos que deberían estar cargados y/o marca `revisar` (alta rápida desde un viaje).
   * Si falta algo se avisa en el listado y en la ficha, sin impedir guardar. Al guardar la ficha se quita la marca.
   */
  completitud?: { campos?: string[]; revisar?: boolean };
}

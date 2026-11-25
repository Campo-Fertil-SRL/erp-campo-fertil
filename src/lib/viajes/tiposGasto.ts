// FB-288: viaje encontrado por CTG (sin acceso a la base: el tipo se usa también en el navegador).
export interface ViajeCtg { id: number; camionId: number | null; numero: string; fecha: string; estado: string; camion: string | null; acoplado: string | null; chofer: string | null; recorrido: string; texto: string }

-- FB-102: a qué va cada ajuste del chofer en el estado de resultados de camiones. Aditiva: columna nueva vacía
-- (los ajustes ya cargados quedan «sin clasificar» y no cambian ningún importe).
-- AlterTable
ALTER TABLE "ajustes_chofer" ADD COLUMN "imputacion" TEXT;

-- FB-104: motivo al anular un adelanto. Aditiva: columna nueva vacía.
-- AlterTable
ALTER TABLE "adelantos_chofer" ADD COLUMN "motivo_anulacion" TEXT;

-- FB-321: movilidades (equipos de categoría MOVILIDAD) con descripción y responsable
-- AlterTable
ALTER TABLE "equipos" ADD COLUMN     "descripcion" TEXT,
ADD COLUMN     "responsable" TEXT;


-- Tipos de movilidad
INSERT INTO "tipos_equipo" ("nombre", "categoria") VALUES ('Pick-up', 'MOVILIDAD'), ('Auto', 'MOVILIDAD'), ('Utilitario', 'MOVILIDAD'), ('Moto', 'MOVILIDAD') ON CONFLICT ("nombre") DO NOTHING;

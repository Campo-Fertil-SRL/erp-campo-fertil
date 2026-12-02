-- FB-313: choferes y equipos de los fleteros; CUIL del chofer del fletero en viaje y orden (aditiva)
-- AlterTable
ALTER TABLE "ordenes_carga" ADD COLUMN     "acoplado" TEXT,
ADD COLUMN     "chofer_cuil" TEXT;

-- AlterTable
ALTER TABLE "viajes" ADD COLUMN     "fletero_chofer_cuil" TEXT;

-- CreateTable
CREATE TABLE "choferes_fletero" (
    "id" SERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "cuil" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "choferes_fletero_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipos_fletero" (
    "id" SERIAL NOT NULL,
    "proveedor_id" INTEGER NOT NULL,
    "dominio" TEXT NOT NULL,
    "acoplado" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipos_fletero_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "choferes_fletero_proveedor_id_idx" ON "choferes_fletero"("proveedor_id");

-- CreateIndex
CREATE INDEX "equipos_fletero_proveedor_id_idx" ON "equipos_fletero"("proveedor_id");

-- AddForeignKey
ALTER TABLE "choferes_fletero" ADD CONSTRAINT "choferes_fletero_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipos_fletero" ADD CONSTRAINT "equipos_fletero_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


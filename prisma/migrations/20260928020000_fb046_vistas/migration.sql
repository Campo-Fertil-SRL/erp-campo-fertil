-- FB-046: vistas guardadas de los listados. Aditiva: solo tablas nuevas.
-- CreateTable
CREATE TABLE "vistas" (
    "id" SERIAL NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "pantalla" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "compartida" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vistas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vistas_preferidas" (
    "usuario_id" INTEGER NOT NULL,
    "pantalla" TEXT NOT NULL,
    "vista_id" INTEGER NOT NULL,

    CONSTRAINT "vistas_preferidas_pkey" PRIMARY KEY ("usuario_id","pantalla")
);

-- CreateIndex
CREATE INDEX "vistas_pantalla_idx" ON "vistas"("pantalla");

-- CreateIndex
CREATE UNIQUE INDEX "vistas_usuario_id_pantalla_nombre_key" ON "vistas"("usuario_id", "pantalla", "nombre");

-- AddForeignKey
ALTER TABLE "vistas" ADD CONSTRAINT "vistas_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vistas_preferidas" ADD CONSTRAINT "vistas_preferidas_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vistas_preferidas" ADD CONSTRAINT "vistas_preferidas_vista_id_fkey" FOREIGN KEY ("vista_id") REFERENCES "vistas"("id") ON DELETE CASCADE ON UPDATE CASCADE;


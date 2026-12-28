-- FB-453: archivos de configuración del servidor en la base (para correr en la nube sin disco propio). Aditiva.
-- CreateTable
CREATE TABLE "archivos_servidor" (
    "clave" TEXT NOT NULL,
    "contenido" BYTEA NOT NULL,
    "actualizado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "archivos_servidor_pkey" PRIMARY KEY ("clave")
);


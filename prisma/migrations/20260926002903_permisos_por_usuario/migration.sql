-- CreateTable
CREATE TABLE "usuarios_permisos" (
    "usuario_id" INTEGER NOT NULL,
    "permiso_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,

    CONSTRAINT "usuarios_permisos_pkey" PRIMARY KEY ("usuario_id","permiso_id")
);

-- AddForeignKey
ALTER TABLE "usuarios_permisos" ADD CONSTRAINT "usuarios_permisos_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuarios_permisos" ADD CONSTRAINT "usuarios_permisos_permiso_id_fkey" FOREIGN KEY ("permiso_id") REFERENCES "permisos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

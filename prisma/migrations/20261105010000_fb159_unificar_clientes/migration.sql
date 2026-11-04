-- FB-159: unificar clientes repetidos (aditiva)
ALTER TABLE "clientes" ADD COLUMN "unificado_en_id" INTEGER;
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_unificado_en_id_fkey" FOREIGN KEY ("unificado_en_id") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

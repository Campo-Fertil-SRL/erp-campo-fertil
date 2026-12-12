-- FB-390: importe a cargar en el archivo del banco (Recibo) cuando no es el neto − adelantos (ej. choferes)
ALTER TABLE "sueldos_empleado" ADD COLUMN     "monto_banco" DECIMAL(14,2);

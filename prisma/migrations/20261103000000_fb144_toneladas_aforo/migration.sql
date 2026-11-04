-- FB-144: toneladas de aforo del viaje (aditiva)
ALTER TABLE "viajes" ADD COLUMN "toneladas_aforo" DECIMAL(12,4);

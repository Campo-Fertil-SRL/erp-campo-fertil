-- FB-232: origen del precio de la cosecha (aditiva)
ALTER TABLE "cosechas" ADD COLUMN "precio_origen" TEXT,
ADD COLUMN "precio_detalle" TEXT;

-- FB-129 a FB-132. Aditiva: columnas nuevas; no cambia ningún dato existente salvo numerar los choferes.

-- FB-129: N° de chofer propio, correlativo. Los existentes se numeran en el orden en que se cargaron.
CREATE SEQUENCE "choferes_numero_seq";
ALTER TABLE "choferes" ADD COLUMN "numero" INTEGER;
UPDATE "choferes" c SET "numero" = o.n FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "id") AS n FROM "choferes") o WHERE c."id" = o."id";
SELECT setval('"choferes_numero_seq"', COALESCE((SELECT MAX("numero") FROM "choferes"), 0) + 1, false);
ALTER TABLE "choferes" ALTER COLUMN "numero" SET DEFAULT nextval('"choferes_numero_seq"');
ALTER TABLE "choferes" ALTER COLUMN "numero" SET NOT NULL;
ALTER SEQUENCE "choferes_numero_seq" OWNED BY "choferes"."numero";
CREATE UNIQUE INDEX "choferes_numero_key" ON "choferes"("numero");

-- FB-130: tarifa llena o % (vacío en los viajes anteriores: siguen con la tarifa del chofer/fletero cargada aparte)
ALTER TABLE "viajes" ADD COLUMN "tarifa_llena" BOOLEAN;
ALTER TABLE "viajes" ADD COLUMN "porcentaje_tarifa" DECIMAL(5,2);
-- FB-131: se afora (informativo)
ALTER TABLE "viajes" ADD COLUMN "aforo" BOOLEAN NOT NULL DEFAULT false;
-- FB-132: movimiento interno
ALTER TABLE "viajes" ADD COLUMN "movimiento_interno" BOOLEAN NOT NULL DEFAULT false;

-- FB-134: amortización con cantidad de meses
ALTER TABLE "amortizaciones_camion" ADD COLUMN "cuotas" INTEGER;

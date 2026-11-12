-- FB-178: campo usado para agricultura y ganadería: contrato ganadero aparte, con sus hectáreas (aditiva)
ALTER TABLE "campos" ADD COLUMN "arrendamiento_ha" DECIMAL(12,2),
ADD COLUMN "arrendamiento_ganadero_forma" TEXT,
ADD COLUMN "arrendamiento_ganadero_moneda" TEXT,
ADD COLUMN "arrendamiento_ganadero_valor_ha" DECIMAL(16,4),
ADD COLUMN "arrendamiento_ganadero_grano" TEXT,
ADD COLUMN "arrendamiento_ganadero_ha" DECIMAL(12,2);

ALTER TABLE "pagos_arrendamiento" ADD COLUMN "parte" TEXT NOT NULL DEFAULT 'AGRICOLA';

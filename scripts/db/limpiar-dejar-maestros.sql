-- LIMPIEZA: deja solo los maestros (FB-060).
-- QUEDAN: choferes, unidades/equipos (tractores, acoplados, maquinaria), campos y lotes, ingenieros agrónomos,
--         reglas de comisión (salvo las de un cliente puntual), documentos y vencimientos, historial de estados de
--         equipos, usuarios, roles, permisos, configuración y listas del sistema, y la auditoría (nunca se borra).
-- SE BORRA: todos los movimientos (viajes, liquidaciones, pagos, facturas, cobranzas, caja y banco, compras, stock,
--         combustible, mantenimientos, cubiertas, agricultura) y los clientes, proveedores, tarifas y artículos.
-- Todo o nada: se ejecuta en UNA transacción (psql -1). Si cualquier paso falla, no se borra nada.
-- Las numeraciones de lo borrado vuelven a empezar desde 1.
-- Uso: psql "$DB_URL" -v ON_ERROR_STOP=1 -1 -f limpiar-dejar-maestros.sql

DO $$
DECLARE
  borrar text[] := ARRAY[
    -- Transporte
    'viajes', 'gastos_viaje', 'historial_estados_viaje', 'tarifas',
    -- Choferes: liquidaciones y cuenta corriente
    'liquidaciones', 'liquidacion_items', 'historial_liquidaciones', 'adelantos_chofer', 'ajustes_chofer',
    'pagos_chofer', 'pagos_chofer_items',
    -- Clientes: facturas, cobranzas
    'clientes', 'comprobantes_clientes', 'comprobantes_clientes_items', 'cobranzas', 'cobranzas_medios', 'imputaciones_cobranzas',
    -- Proveedores: facturas, pagos
    'proveedores', 'comprobantes_proveedores', 'pagos', 'pagos_medios', 'imputaciones_pagos',
    -- Caja y banco
    'movimientos_tesoreria',
    -- Compras y stock
    'articulos', 'ordenes_compra', 'items_orden_compra', 'historial_ordenes_compra', 'recepciones', 'recepciones_items',
    'movimientos_stock', 'stock_articulos',
    -- Flota: movimientos
    'cargas_combustible', 'gastos_flota', 'mantenimientos', 'cubiertas', 'eventos_cubiertas', 'instalaciones_cubiertas',
    -- Agricultura: movimientos
    'siembras', 'labores', 'cosechas', 'gastos_agricolas', 'comisiones_agricolas', 'usos_ganaderos', 'gastos_distribucion'
  ];
  pendientes text[];
  quedan text[];
  t text;
  r record;
  avance boolean;
  pasada int;
BEGIN
  SELECT coalesce(array_agg(x), '{}') INTO pendientes FROM unnest(borrar) x WHERE to_regclass('public.' || x) IS NOT NULL;

  -- Protección: ningún maestro que se conserva puede borrarse "en cascada" por borrar lo de la lista.
  FOR r IN
    SELECT c.conrelid::regclass::text AS tabla FROM pg_constraint c
    WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace AND c.confdeltype = 'c'
      AND c.confrelid::regclass::text = ANY (borrar) AND NOT (c.conrelid::regclass::text = ANY (borrar))
  LOOP
    RAISE EXCEPTION 'No se limpia: borrar arrastraría datos de % (que se conserva)', r.tabla;
  END LOOP;

  -- Una regla de comisión de un cliente puntual pierde sentido sin el cliente: se borra (si no, al borrar el cliente
  -- quedaría como regla general para todos).
  IF to_regclass('public.reglas_comision_chofer') IS NOT NULL THEN
    DELETE FROM reglas_comision_chofer WHERE cliente_id IS NOT NULL;
  END IF;

  FOR pasada IN 1..2 LOOP
    -- Se borra tabla por tabla; si una todavía está referenciada por otra a borrar, se reintenta en la vuelta siguiente.
    LOOP
      avance := false;
      quedan := '{}';
      FOREACH t IN ARRAY pendientes LOOP
        BEGIN
          EXECUTE format('DELETE FROM %I', t);
          avance := true;
        -- PostgreSQL 17+ informa ON DELETE RESTRICT como restrict_violation (antes, foreign_key_violation)
        EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
          quedan := quedan || t;
        END;
      END LOOP;
      pendientes := quedan;
      EXIT WHEN cardinality(pendientes) = 0 OR NOT avance;
    END LOOP;
    EXIT WHEN cardinality(pendientes) = 0;

    -- Lo que queda trabado está referenciado desde un maestro que se conserva.
    IF pasada = 1 THEN
      -- Cualquier otra referencia opcional desde un maestro conservado a algo borrado queda vacía.
      FOR r IN
        SELECT c.conrelid::regclass::text AS tabla, a.attname AS columna, a.attnotnull AS obligatoria
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f'
          AND c.connamespace = 'public'::regnamespace
          AND c.confrelid::regclass::text = ANY (pendientes)
          AND NOT (c.conrelid::regclass::text = ANY (borrar))
      LOOP
        IF r.obligatoria THEN
          RAISE EXCEPTION 'No se puede limpiar: % (%) es obligatorio y apunta a datos que se borran', r.tabla, r.columna;
        END IF;
        EXECUTE format('UPDATE %I SET %I = NULL WHERE %I IS NOT NULL', r.tabla, r.columna, r.columna);
      END LOOP;
    END IF;
  END LOOP;

  IF cardinality(pendientes) > 0 THEN
    RAISE EXCEPTION 'No se pudo limpiar (siguen referenciadas): %', array_to_string(pendientes, ', ');
  END IF;

  -- Numeraciones de lo borrado desde 1 (viajes, liquidaciones, adelantos, órdenes de compra…)
  FOR r IN
    SELECT pg_get_serial_sequence(format('%I', table_name), column_name) AS secuencia
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ANY (borrar) AND column_default LIKE 'nextval(%'
  LOOP
    IF r.secuencia IS NOT NULL THEN PERFORM setval(r.secuencia, 1, false); END IF;
  END LOOP;
  IF to_regclass('public.talonarios') IS NOT NULL THEN
    UPDATE talonarios SET proximo = 1;
  END IF;

  INSERT INTO auditoria (operacion, modulo, registro_id, despues)
  VALUES ('LIMPIEZA_DATOS', 'sistema', NULL,
          jsonb_build_object('detalle', 'Se borraron movimientos, clientes, proveedores, tarifas y artículos; quedaron choferes, unidades y campos (FB-060)'));
END $$;

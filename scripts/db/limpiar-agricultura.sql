-- BORRAR CAMPOS (FB-075): borra todo lo de agricultura para volver a importar el archivo de campos desde cero.
-- SE BORRA: campos, lotes, siembras, labores, cosechas, gastos agrícolas (y su distribución), usos ganaderos,
--           comisiones agrícolas calculadas, pagos del arrendamiento (FB-080) y contratos de arrendamiento (FB-178).
-- QUEDA: todo lo demás (viajes, choferes, liquidaciones, adelantos, cuentas…), y además ingenieros agrónomos,
--        campañas, cultivos y reglas de comisión agrícola (la importación los vuelve a encontrar por nombre).
--        Los viajes, órdenes de compra, movimientos de stock y cargas de combustible que apuntaban a un campo, lote,
--        cosecha o labor se conservan, sin ese vínculo.
-- Todo o nada: se ejecuta en UNA transacción (psql -1). Si cualquier paso falla, no se borra nada.
-- Uso: psql "$DB_URL" -v ON_ERROR_STOP=1 -1 -f limpiar-agricultura.sql

DO $$
DECLARE
  borrar text[] := ARRAY[
    'campos', 'lotes', 'siembras', 'labores', 'cosechas', 'gastos_agricolas', 'gastos_distribucion',
    'usos_ganaderos', 'comisiones_agricolas', 'pagos_arrendamiento', 'contratos_arrendamiento'
  ];
  pendientes text[];
  quedan text[];
  t text;
  r record;
  avance boolean;
  pasada int;
BEGIN
  SELECT coalesce(array_agg(x), '{}') INTO pendientes FROM unnest(borrar) x WHERE to_regclass('public.' || x) IS NOT NULL;

  -- Protección: nada que se conserva puede borrarse "en cascada".
  FOR r IN
    SELECT c.conrelid::regclass::text AS tabla FROM pg_constraint c
    WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace AND c.confdeltype = 'c'
      AND c.confrelid::regclass::text = ANY (borrar) AND NOT (c.conrelid::regclass::text = ANY (borrar))
  LOOP
    RAISE EXCEPTION 'No se borra: arrastraría datos de % (que se conserva)', r.tabla;
  END LOOP;

  -- Lo que se conserva y apunta a lo que se borra queda sin ese vínculo (si el vínculo es obligatorio, no se borra nada).
  FOR r IN
    SELECT c.conrelid::regclass::text AS tabla, a.attname AS columna, a.attnotnull AS obligatoria
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f'
      AND c.connamespace = 'public'::regnamespace
      AND c.confrelid::regclass::text = ANY (borrar)
      AND NOT (c.conrelid::regclass::text = ANY (borrar))
  LOOP
    IF r.obligatoria THEN
      RAISE EXCEPTION 'No se puede borrar: % (%) es obligatorio y apunta a datos de campos', r.tabla, r.columna;
    END IF;
    EXECUTE format('UPDATE %I SET %I = NULL WHERE %I IS NOT NULL', r.tabla, r.columna, r.columna);
  END LOOP;

  -- Tabla por tabla; si una todavía está referenciada por otra a borrar, se reintenta en la vuelta siguiente.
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

  IF cardinality(pendientes) > 0 THEN
    RAISE EXCEPTION 'No se pudo borrar (siguen referenciadas): %', array_to_string(pendientes, ', ');
  END IF;

  -- Numeraciones desde 1 (las tablas quedaron vacías)
  FOR r IN
    SELECT pg_get_serial_sequence(format('%I', table_name), column_name) AS secuencia
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ANY (borrar) AND column_default LIKE 'nextval(%'
  LOOP
    IF r.secuencia IS NOT NULL THEN PERFORM setval(r.secuencia, 1, false); END IF;
  END LOOP;

  INSERT INTO auditoria (operacion, modulo, registro_id, despues)
  VALUES ('LIMPIEZA_DATOS', 'agricultura', NULL,
          jsonb_build_object('detalle', 'Se borraron campos, lotes, siembras, labores, cosechas, gastos agrícolas, usos ganaderos y comisiones agrícolas para volver a importar (FB-075)'));
END $$;

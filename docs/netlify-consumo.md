# Consumo de Netlify (plan gratuito, créditos limitados)

Netlify se usa **solo** para las pruebas online. Para no gastar créditos:

- **Deploy Previews** (PR a `main`) para probar cambios; **Production Deploy** solo con versión nueva estable.
- `scripts/netlify/ignorar-build.sh` no construye si solo cambió documentación, pruebas, lanzadores o Docker, y en
  producción solo con versión nueva o `[online]` en el commit (`[sin-online]` lo evita).
- Sin middleware/edge functions, sin sondeos periódicos, estáticos con caché de 1 año, archivos adjuntos no se guardan en Netlify.
- Revisar el consumo real en Netlify → *Usage & billing* (el precio en créditos de cada deploy y del cómputo lo fija Netlify y puede cambiar).

Si se detecta consumo alto de bandwidth, requests o cómputo, se anota acá con la optimización propuesta.

## Registro de deploys

| Fecha | Versión | Deploy | Tipo | Motivo | Producción |
|---|---|---|---|---|---|
| 2026-09-29 | v0.25.0 | primer deploy | Production | Conexión inicial del sitio: **falló** al compilar (faltaba `DATABASE_URL`); corregido en v0.25.1 | Sí (fallido) |
| 2026-09-29 | v0.25.1 | merge PR #2 | Production | Cancelado (sin variables de entorno cargadas todavía) | No |
| 2026-09-29 | v0.25.1 | Trigger deploy manual | Production | Primera publicación online correcta, con las variables de Neon cargadas (migraciones + usuarios y datos demo) | Sí |
| 2026-09-29 | v0.25.2 | PR #3 | Deploy Preview | Etiqueta PRUEBAS ONLINE y Dashboard (FB-058) | No |
| 2026-10-01 | v0.25.2 | merge PR #3 | Production | Versión nueva: etiqueta, Dashboard más rápido; base Neon nueva en Ohio | Sí |
| 2026-10-05 | v0.27.0 | merge PR #10 | Production | Versión nueva: importar viajes, remito por cliente, logo oficial, PDF de liquidación y colores de la marca (v0.26.0–v0.27.0; las intermedias se publicaron solo para la PC con `[sin-online]`) | Sí |
| 2026-10-05 | v0.28.0 | merge PR #11 | Production | Versión nueva: importes con formato, menú contraíble, tablero de siembra, adelantos sin medio, cuenta corriente y orden de pago, logo sin caché vieja (backup online previo hecho por la usuaria) | Sí |
| 2026-10-09 | v0.29.0 | merge PR #12 | Production | Versión nueva: importar adelantos a choferes (backup online previo hecho por la usuaria) | Sí |
| 2026-10-09 | v0.29.0 | merge PR #13 | — | Opción `ERP.bat → 13` (borrar campos): solo scripts de la PC, `[sin-online]`, sin build | No |
| 2026-10-11 | v0.31.0 | merge PR (v0.30.0 + v0.31.0 juntos) | Production | Versión nueva: campos con arrendamiento, lotes por campaña, cotizaciones, costos por campaña (FB-080) y estado de resultados de camiones (FB-081); migraciones aditivas; backup online previo hecho por la usuaria | Sí |
| 2026-10-11 | v0.31.1 | merge PR #16 | Production | Finanzas deshabilitado para todos y tablero de transporte sin facturación (FB-082); sin cambios en la base | Sí |

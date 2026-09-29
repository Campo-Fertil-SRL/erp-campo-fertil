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
| — | — | — | — | Netlify todavía no conectado (esperando que la usuaria cree el sitio) | — |

# Reglas de negocio

## Generales
1. Toda la interfaz está en español; números con formato argentino (se acepta `1.250,5` y `1250.5`).
2. Nada se elimina físicamente: baja lógica (`activo`) con auditoría. Lo inactivo no se ofrece para nuevas operaciones pero conserva su historial.
3. Toda alta, edición, baja, cambio de estado, cambio de permisos, login, bloqueo y exportación queda en **auditoría** (usuario, fecha, antes/después).
4. Validación en navegador **y** en servidor (el servidor es la única que cuenta). Opciones y relaciones se revalidan contra la base.
5. Regla de históricos: nunca recalcular silenciosamente operaciones cerradas; usar snapshots.

## Clientes y proveedores
- CUIT opcional pero, si se informa, debe ser válido (dígito verificador) y único.

## Campos y lotes
- Superficie productiva ≤ superficie total (campo) / ≤ superficie del lote.
- Campo alquilado ⇒ vencimiento de contrato obligatorio; vencimiento ≥ inicio.
- La suma de lotes activos que supere la superficie del campo se **advierte** (no bloquea).
- El nombre de un lote es único dentro de su campo.
- Alertas: contrato de alquiler vencido o por vencer en 90 días.

## Campañas
- Nombre `AAAA/AAAA` con años consecutivos; fecha fin ≥ inicio.

## Flota
- Camiones, acoplados y otros equipos comparten el modelo `equipos`; la categoría la fija el módulo y el tipo debe pertenecer a esa categoría.
- Interno y patente únicos (patente normalizada: mayúsculas sin espacios ni guiones).
- El **estado** se elige al dar de alta y luego solo se cambia desde la ficha, con fecha y motivo: se cierra el tramo vigente y se abre uno nuevo. No se puede cambiar al mismo estado ni a una fecha anterior al inicio del estado vigente.
- **Días parado** = suma de tramos en estados marcados “cuenta como parado” (Parado, Mantenimiento, Fuera de servicio por defecto), recortados a la ventana consultada.
- Chofer habitual: se asigna en el camión (una única fuente de verdad); la ficha del chofer lo muestra.

## Choferes
- DNI de 7 u 8 dígitos, único. CUIL validado. % de comisión 0–100.
- Alertas de licencia: vencida, ≤7, ≤15, ≤30 días.

## Usuarios y permisos
- Roles base: Administrador, Administración, Campo, Logística, Mantenimiento, Chofer, Consulta (+ roles nuevos desde la app).
- Acciones: ver, crear, editar, eliminar/anular, aprobar, liquidar, configurar, exportar.
- El seed solo asigna permisos iniciales al **crear** un rol: los cambios hechos desde la app nunca se pisan.
- No se puede desactivar el propio usuario ni cambiar el propio rol; siempre queda un Administrador activo.

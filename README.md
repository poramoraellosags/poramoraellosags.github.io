# Catálogo de Por Amor a Ellos Ags

Sitio: https://poramoraellosags.github.io/

## Cómo se actualiza
Cada hora se revisa Notion. Aparecen los adoptables con **Estado: Disponible** y **Difusión** activada, que tengan nombre y al menos una foto. Al cambiar cualquiera de esas dos opciones, salen del catálogo en la siguiente revisión.

Para no esperar: pestaña **Actions** > **Actualizar catálogo** > **Run workflow**.

## Si algo falla
GitHub avisa por correo y el sitio se queda como estaba. En **Actions** se ve el motivo. Lo más común es que el token de Notion haya cambiado: se reemplaza en **Settings > Secrets and variables > Actions > NOTION_TOKEN**.

## Quitar el modo de pruebas
En `config.json`, cambia `"enPruebas": true` por `false`. Eso quita el aviso de pruebas y permite que Google muestre el sitio.

## Reglas
- Este repositorio es público: nunca subas aquí tokens, documentos ni datos de personas.
- Los campos que se publican están en la función `publico()` de `scripts/generar.mjs`.

# Hacer privado el código del TPV sin cortar las actualizaciones (13-dic-2026)

## Por qué

`recipokdev/TPVRecipok` y `recipokdev/TPVRecipok-Beta` son **públicos**: cualquiera puede descargar el código entero del
TPV y la documentación interna. Además, el `package.json` decía `"license": "ISC"`, una licencia libre que permite
copiar.

Son públicos porque el TPV instalado busca las versiones nuevas en las *releases* de esos mismos repositorios (sin
token). Si se hacen privados sin más, **los TPV de los clientes dejan de encontrar actualizaciones**.

## La solución

Separar el código de los instaladores:

| Repositorio | Contenido | Visibilidad |
|---|---|---|
| `recipokdev/TPVRecipok` | código | **privado** (al final) |
| `recipokdev/TPVRecipok-Beta` | código beta | **privado** (al final) |
| `recipokdev/TPVRecipok-Releases` (nuevo) | solo instaladores (*releases*) y `build/update-policy.stable.json` | público |
| `recipokdev/TPVRecipok-Beta-Releases` (nuevo) | solo instaladores beta y `build/update-policy.beta.json` | público |

## Qué cambia en esta rama

- `main.js`: `GITHUB_UPDATE_REPOS` y `DEFAULT_UPDATE_POLICY_URLS` apuntan a los repositorios nuevos.
- `build/channel-stable.json` y `build/channel-beta.json`: `updatePolicyUrl` apunta a los repositorios nuevos.
- `electron-builder.stable.json` y `electron-builder.beta.json`: `publish` tiene **dos destinos**. El primero (el
  nuevo) es el que queda grabado en la app (`app-update.yml`); comprobado con un build: `repo: TPVRecipok-Releases`. El
  segundo (el antiguo) sirve para que los TPV que todavía tienen la versión vieja encuentren la versión puente.
- `.github/workflows/release.yml`: publica con el secret `RELEASES_TOKEN` (el `GITHUB_TOKEN` de Actions solo puede
  escribir en su propio repositorio) y falla con un mensaje claro si falta.
- `LICENSE` nuevo («Todos los derechos reservados»), y `package.json` con `"license": "UNLICENSED"` y
  `"private": true`.

## Pasos, en este orden

### 1. Antes de fusionar esta rama

1. **Crear los dos repositorios públicos nuevos** en la cuenta `recipokdev`: `TPVRecipok-Releases` y
   `TPVRecipok-Beta-Releases`. Con un README (texto abajo) para que tengan rama `main`.
2. **Subir la política** a cada uno, en la misma ruta que hoy:
   - `TPVRecipok-Releases`: `build/update-policy.stable.json` (copia exacta de la de este repositorio).
   - `TPVRecipok-Beta-Releases`: `build/update-policy.beta.json`.
3. **Crear un token** de GitHub (*fine-grained*), dueño `recipokdev`, con acceso solo a `TPVRecipok`,
   `TPVRecipok-Releases`, `TPVRecipok-Beta` y `TPVRecipok-Beta-Releases`, y permiso **Contents: Read and write**.
   Guardarlo como secret **`RELEASES_TOKEN`** en `TPVRecipok` (y en `TPVRecipok-Beta` si se va a publicar una beta).
   Apuntar la fecha de caducidad del token: cuando caduque, las publicaciones fallarán.
4. **Adaptar los scripts locales de `tools/release/`** (no están en el repositorio, por eso no van en esta rama):
   - `manage-update-policy.js`, `policy-incident-auto.js`, `policy-recover-auto.js` y similares: **mientras dure la
     transición**, la política se tiene que escribir en los **dos** sitios (repositorio antiguo y nuevo). Los TPV viejos
     la leen del antiguo y los nuevos, del nuevo. Si solo se actualiza uno, un bloqueo de versión no llega a la mitad de
     los clientes.
   - `run-release.js --remote beta-repo`: sigue empujando el código al repositorio beta. Correcto mientras ese
     repositorio exista; cuando sea privado, igual.
5. **Enlaces de descarga para clientes nuevos** (web, correos, manual): cambiar los que apunten a
   `github.com/recipokdev/TPVRecipok/releases` por `github.com/recipokdev/TPVRecipok-Releases/releases`.

### 2. Publicar la versión puente

Fusionar esta rama y publicar la siguiente versión normal (p. ej. `0.2.91`) con el flujo de siempre. Comprobar que
aparece **en los dos** repositorios con `latest.yml`, el `.exe` y el `.blockmap`.

- Los TPV con versión ≤ 0.2.90 la encuentran en `TPVRecipok` (el antiguo) y se actualizan.
- A partir de esa versión, buscan las actualizaciones en `TPVRecipok-Releases`.

### 3. Esperar a que todos los clientes la tengan

Mirar las versiones por cliente (`tools/ops/client_versions_digest.php` o el registro del servidor) hasta que **todos**
los TPV activos estén en la versión puente o posterior. Ojo con los TPV que llevan días apagados o en los que la instalación
de actualizaciones falla. Mientras tanto se siguen publicando versiones en los dos
sitios, sin cambiar nada.

Si hay clientes en el canal beta (la última beta es de junio), hace falta también una beta puente publicada con
`electron-builder.beta.json`.

### 4. Cerrar

1. Quitar el segundo destino (`TPVRecipok` / `TPVRecipok-Beta`) de `publish` en `electron-builder.*.json`, y dejar de
   escribir la política en el repositorio antiguo.
2. Hacer **privados** `TPVRecipok` y `TPVRecipok-Beta` (Settings → General → Danger Zone → Change visibility).
3. Comprobar desde un TPV ya migrado que «Buscar actualizaciones» sigue funcionando.

## Qué le pasa a un TPV que no se actualizó a tiempo

Si se cierra el repositorio antiguo con un TPV todavía en una versión vieja:
- La búsqueda de versiones falla y el TPV la reintenta en cada arranque, con la ventanita de espera y el botón «Entrar
  ahora» a los 10 segundos. Puede vender, pero no se actualiza.
- La política falla y se usan los valores por defecto (no bloquea nada).
- Arreglo: instalar a mano el instalador de `TPVRecipok-Releases`.

## Vuelta atrás

Hasta el paso 4, todo es reversible: el repositorio antiguo sigue recibiendo todas las versiones. Si algo falla, se
revierte esta rama y se publica otra versión.

## Coste a tener en cuenta

En un repositorio privado, los minutos de GitHub Actions son limitados según el plan de la cuenta, y los de Windows cuentan
el doble. Con dos o más versiones al día puede acercarse al límite del plan gratuito: revisarlo en Settings → Billing antes
del paso 4.

## Lo que esto NO arregla

- **Lo que ya se descargó** no se puede recuperar: el código hasta hoy sigue en las copias que se hayan hecho.
- **Lo que va compilado dentro del instalador** sigue siendo accesible para quien lo descargue, porque los instaladores
  siguen siendo públicos. Ver `docs/privacidad-fase1-diseno.md` (fase 3).

## README para los repositorios nuevos

```
# TPV Recipok – instaladores

Este repositorio solo contiene los instaladores publicados de TPV Recipok y la política de actualización que usa el
programa. No contiene código fuente.

Copyright (c) 2025-2026 Recipok. Todos los derechos reservados.
```

## Estado (14-dic-2026)

- Repositorios `TPVRecipok-Releases` y `TPVRecipok-Beta-Releases` creados (publicos, con README y politica); `RELEASES_TOKEN` guardado.
- Scripts locales de `tools/release/` adaptados (no estan en git): `releases-repos.js` y `publish-policy.js` escriben la politica en el repositorio de
  instaladores; `policy-incident-auto.js` / `policy-recover-auto.js` la escriben en los dos sitios y borran la release mala en los dos;
  `policy-doctor.js` avisa si las dos politicas difieren. Primera subida a mano: `node tools/release/publish-policy.js --channel stable`.
- La CI comprueba al empezar que el token puede escribir en los dos repositorios del canal; si no puede, no compila ni publica nada.
- `build/linux/debian/postinst` descarga el AppImage de `TPVRecipok-Releases`.

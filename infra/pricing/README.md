# Plataforma de pricing (P2)

Todo lo que necesita un servicio para aplicar el plan de un club con SPACE: conexión, nombres exactos, peticiones de ejemplo y cómo traducir las respuestas a nuestros errores. Lo mantiene P2; si algo cambia, avisamos a todas las parejas.

> Los ejemplos de respuesta de este documento están **capturados de un SPACE real** (imagen `ghcr.io/scorelabus/space-api:1.9.1`) con [`PadelCloud.yml`](PadelCloud.yml) cargado, no copiados de la documentación.

| Fichero | Qué es |
|---|---|
| [`PadelCloud.yml`](PadelCloud.yml) | El pricing en Pricing2Yaml 3.0. Fuente única: lo carga SPACE, lo lee el mock y es lo que se sube a SPHERE |
| [`ejemplos.http`](ejemplos.http) | Las peticiones de este documento, ejecutables con la extensión REST Client de VS Code |
| `mock/` | Mock de SPACE para desarrollo y tests (ver [§8](#8-mock-de-space)) |
| [`scripts/space-real.js`](scripts/space-real.js) | Comprueba el SPACE real y le carga los clubes de prueba (ver [SPACE real](#space-real)) |

**Pricing publicado en SPHERE:** <https://sphere.score.us.es/pricings/6aea32f561b075b132487146/padelcloud> (público, en la organización Grupo-4). Es [`PadelCloud.yml`](PadelCloud.yml) `1.0.0` y pasa las 14 comprobaciones de SPHERE, incluida «Ready for enforcement». La copia de SPHERE está en la sintaxis `3.1` (`variables: {}` y otro formato del YAML) porque se convirtió al validarla con Pricing4TS; planes, límites, precios y add-ons son los mismos. El repo sigue en `3.0`, que es la que está probada con SPACE 1.9.1 y con el mock.

> Pricing4TS (`retrievePricingFromPath`) **reescribe el fichero que lee** a la última sintaxis. Para validar el YAML con él, pasadle una copia, no `infra/pricing/PadelCloud.yml`.

Diseño comercial y customer agreement: [`docs/entregas/01-diseno/pricing.md`](../../docs/entregas/01-diseno/pricing.md) y [`customer-agreement.md`](../../docs/entregas/01-diseno/customer-agreement.md).

Dos cosas de SPHERE que conviene saber al leer `pricing.md`:

- **«Ilimitado»** sale como `1000000` (por ejemplo, «1000000 pistas» en Premium), porque Pricing2Yaml no tiene un valor infinito y es el número que usa SPACE ([§2](#2-nombres-exactos)).
- **`peticionesMinuto`** es un límite no renovable de valor fijo (`pricing.md` §3): SPACE no lo consume, solo da el valor, y la ventana de un minuto la aplica el gateway. Marcarlo como renovable haría que SPACE llevara un contador que nadie usa.

---

## 1. Conexión

| Variable | Valor | Notas |
|---|---|---|
| `SPACE_URL` | En la nube (Kubero): `https://space.score.us.es` ([SPACE real](#space-real)) · en local y en la CI: `http://space-mock:5403` ([mock](#8-mock-de-space)) | Sin `/api/v1`: las rutas cuelgan de `${SPACE_URL}/api/v1` |
| `SPACE_API_KEY` | En la nube, la clave de la organización `fis-2627-g4` (`org_…`) · con el mock, cualquiera (`org_dev`) | Va en la cabecera **`x-api-key`**. Solo en variables de entorno, nunca en el repo |

- **Servicio en SPACE:** `padelcloud` (en minúsculas en todos los ids).
- **Un contrato por club.** El `userId` del contrato es el **`clubId`**. El plan siempre es el del club implicado, nunca el del jugador.
- **Solo Clubes crea, cambia y elimina contratos.** El resto de servicios solo evalúa.
- Timeout recomendado: 3 s, con circuit breaker (comunicacion.md §7). Si SPACE no responde, la operación se rechaza con `503` y **no** se ejecuta.

### SPACE real

El SPACE de la nube no lo desplegamos nosotros: lo aloja el SCORE Lab de la US para la asignatura en **<https://space.score.us.es>**, con una organización por grupo. La nuestra es **`fis-2627-g4`**.

- **Pricing cargado:** servicio `PadelCloud` con [`PadelCloud.yml`](PadelCloud.yml) `1.0.0`, el mismo fichero que lee el mock. Comprobado el 2026-12-16 con `space-real.js check`: las 21 comprobaciones dan lo mismo que en el mock, y los 6 clubes de prueba de §8 ya están cargados.
- **Acceso al panel:** «Continue with SCORETech Identity», con la misma cuenta que en SPHERE. Para añadir a alguien a la organización (Members → Add Member, por su usuario, que es el uvus), tiene que haber entrado antes una vez. Si al entrar sale «Verify your email in SCORETech Identity», hay que vincular la cuenta de la Universidad de Sevilla en <https://identity.score.us.es> (Security → Connected identities): el correo de verificación no llega.
- **API key:** en API Keys. Se pone directamente en las variables de cada app de Kubero; no se pasa por el chat del grupo ni se sube al repo.
- **Quién la usa en Kubero:** las apps que consultan SPACE, con las dos variables de la tabla: `gateway` (ya configurado en `stage`), `clubes`, `reservas` y `partidos`. El frontend no: nunca habla con SPACE ([§7](#7-frontend-toggles-por-plan)).

**Comprobarlo y cargar los clubes de prueba** con [`scripts/space-real.js`](scripts/space-real.js). Crea `infra/pricing/.env` (está en `.gitignore`) con `SPACE_URL=https://space.score.us.es` y `SPACE_API_KEY=<clave>`, y desde la raíz del repo:

```sh
node --env-file=infra/pricing/.env infra/pricing/scripts/space-real.js check   # las peticiones de este README, con un club efímero que borra al acabar
node --env-file=infra/pricing/.env infra/pricing/scripts/space-real.js seed    # los 6 clubes de prueba del mock (§8), con sus planes y add-ons
```

`check` termina con código 1 si alguna respuesta no es la que dice este README. `seed` se puede repetir: crea los contratos que faltan y deja los demás con el plan del mock. A diferencia del mock, en el SPACE real **los contratos de prueba se quedan** (no hay `reset`), y el club `…06` vuelve a 0 reservas en cada renovación mensual: basta con lanzar `seed` otra vez. Contra el mock (`SPACE_URL=http://localhost:5403`) funcionan igual **solo si el mock arranca con una clave fija** y el script usa esa misma clave en `SPACE_API_KEY`: en el compose, con `SPACE_MOCK_API_KEY=<clave>`; con `npm start`, con `SPACE_API_KEY=<clave>`. Sin clave fija el mock acepta cualquiera, y `check` falla en «con una clave inventada da 401» (el mock responde `404` porque el contrato no existe).

`check` prueba la API de SPACE. El cliente de Clubes se prueba contra el SPACE real con `npm run test:space-real` desde `services/clubes`, con este mismo `.env` ([docs/clubes](../../docs/clubes/README.md), fila del 2026-12-21).

## 2. Nombres exactos

Ids completos tal como se escriben en la API: `padelcloud-<nombre>`.

### Funcionalidades

| Id | Qué activa | Básico | Pro | Premium | La comprueba |
|---|---|---|---|---|---|
| `padelcloud-pistas` | Publicar pistas | ✓ | ✓ | ✓ | P2 |
| `padelcloud-fotosClub` | Subir fotos del club | ✓ | ✓ | ✓ | P2 |
| `padelcloud-destacadoCercania` | Salir primero en `GET /clubes?cerca=` | — | — | ✓ | P2 |
| `padelcloud-reservasOnline` | Reservar desde la app (incluye el límite `reservasMes`) | ✓ | ✓ | ✓ | P3 |
| `padelcloud-cancelacionLluvia` | Job de lluvia y aviso | — | ✓ | ✓ | P3 |
| `padelcloud-torneos` | Crear torneos (incluye el límite `torneosMes`) | — | ✓ | ✓ | P4 |
| `padelcloud-matchmaking` | Partidos abiertos por nivel | — | ✓ | ✓ | P4 |
| `padelcloud-rankingClub` | `GET /ranking?club=` | — | — | ✓ | P4 |
| `padelcloud-apiAccess` | Acceso a la API (cuota `peticionesMinuto`) | ✓ | ✓ | ✓ | P1 |

Extrafuncionales informativas (no se evalúan, solo aparecen en el pricing token): `padelcloud-soporte` (Email, sin plazo / 48 h / 24 h) y `padelcloud-disponibilidad` (99 % / 99,5 % / 99,5 %).

### Límites de uso

| Id | Básico | Pro | Premium | Tipo | Cómo se usa ([§4](#4-receta-por-límite)) |
|---|---|---|---|---|---|
| `padelcloud-maxPistas` | 2 | 8 | 1.000.000 | No renovable, no se consume | Se lee el valor; Clubes cuenta sus pistas |
| `padelcloud-maxFotos` | 3 | 10 | 30 | No renovable, no se consume | Se lee el valor; Clubes cuenta sus fotos |
| `padelcloud-reservasMes` | 100 | 1.000 | 1.000.000 | **Renovable, se consume** | Se consume 1 por reserva |
| `padelcloud-antelacionDias` | 3 | 7 | 14 | Valor fijo | Se lee el valor |
| `padelcloud-torneosMes` | 0 | 2 | 1.000.000 | **Renovable, se consume** | Se consume 1 por torneo |
| `padelcloud-peticionesMinuto` | 60 | 300 | 1.000 | Valor fijo | Se lee el valor (gateway) |

«Ilimitado» se representa con **1.000.000**: tratadlo como un número normal.

### Planes y add-ons

| Plan (id) | Precio |
|---|---|
| `basico` | 0 €/mes |
| `pro` | 29 €/mes |
| `premium` | 59 €/mes |

| Add-on (id) | Precio | Efecto | Planes | Cantidad |
|---|---|---|---|---|
| `packPistas` | 9 €/mes | +2 a `maxPistas` por unidad | `basico`, `pro` | 1 a 10 |
| `packReservas` | 15 €/mes | +500 a `reservasMes` por unidad | `basico`, `pro` | 1 a 10 |

SPACE ya devuelve los límites **con los add-ons sumados**: ningún servicio tiene que calcularlos.

## 3. Las tres preguntas

### 3.1 ¿Tiene la funcionalidad?

```http
POST {SPACE_URL}/api/v1/features/{clubId}/padelcloud-torneos
x-api-key: {SPACE_API_KEY}
```

```json
// Club Pro
{ "eval": true, "limit": { "padelcloud-torneosMes": 2 }, "used": { "padelcloud-torneosMes": 0 }, "error": null }
// Club Básico
{ "eval": false, "limit": { "padelcloud-torneosMes": 0 }, "used": { "padelcloud-torneosMes": 0 }, "error": null }
```

Se mira **`eval`**. Si la funcionalidad lleva un límite que se consume (`reservasOnline`, `torneos`), `eval` ya incluye la pregunta «¿cabe una más?» y `limit` / `used` dicen cuánto.

### 3.2 ¿Cuánto vale un límite? (pricing token)

Los límites que no se consumen (`maxPistas`, `maxFotos`, `antelacionDias`, `peticionesMinuto`) **no aparecen** en la evaluación (`limit: null`). Su valor se lee del pricing token:

```http
POST {SPACE_URL}/api/v1/features/{clubId}/pricing-token
x-api-key: {SPACE_API_KEY}
```

```json
{ "pricingToken": "eyJhbGciOiJFUzI1NiIs…" }
```

El token es un JWT (ES256). Su payload, para un club Básico con 1 `packPistas`:

```json
{
  "userId": "65a000000000000000000004",
  "features": { "padelcloud-pistas": { "eval": true, "limit": null, "used": null, "error": null }, "…": "…" },
  "pricingContext": {
    "features": { "padelcloud-pistas": true, "padelcloud-torneos": false, "padelcloud-soporte": "Email, sin plazo", "…": "…" },
    "usageLimits": {
      "padelcloud-maxPistas": 4, "padelcloud-maxFotos": 3, "padelcloud-reservasMes": 100,
      "padelcloud-antelacionDias": 3, "padelcloud-torneosMes": 0, "padelcloud-peticionesMinuto": 60
    }
  },
  "subscriptionContext": { "padelcloud-reservasMes": 0, "padelcloud-torneosMes": 0 },
  "subscription": {
    "subscriptionPlans": { "padelcloud": "basico" },
    "subscriptionAddOns": { "padelcloud": { "packPistas": 1 } }
  },
  "iss": "space", "exp": 1797271058
}
```

- Valor de un límite: `payload.pricingContext.usageLimits['padelcloud-<limite>']`.
- Plan actual: `payload.subscription.subscriptionPlans.padelcloud`.
- Como el token llega directamente de SPACE por la red interna, basta con decodificar el payload (base64url). Si queréis verificar la firma, la clave pública está en `GET {SPACE_URL}/api/v1/.well-known/jwks.json`.
- Caduca en 1 h, pero **se cachea como mucho 60 s por club**, en todos los servicios: así un cambio de plan se nota en menos de un minuto.

### 3.3 Registrar un consumo

Se manda la cantidad en el cuerpo de la misma evaluación. SPACE comprueba y consume **en una sola operación atómica**:

```http
POST {SPACE_URL}/api/v1/features/{clubId}/padelcloud-reservasOnline
x-api-key: {SPACE_API_KEY}
Content-Type: application/json

{ "padelcloud-reservasMes": 1 }
```

```json
// Cabía: se ha consumido
{ "eval": true, "limit": { "padelcloud-reservasMes": 100 }, "used": { "padelcloud-reservasMes": 100 }, "error": null,
  "consumptionId": "04c47c62-bbd3-46b9-a6f5-28db9bc0ec4b" }
// No cabía: NO se ha consumido (used es lo que habría llegado a ser)
{ "eval": false, "limit": { "padelcloud-reservasMes": 100 }, "used": { "padelcloud-reservasMes": 101 }, "error": null }
```

- Se acepta mientras `usado + cantidad ≤ límite` (la reserva 100 de 100 entra).
- Solo hay consumo si la respuesta trae **`consumptionId`**. Guardadlo hasta terminar la operación.
- **Deshacer** (si después falla vuestra operación, por ejemplo al guardar en Mongo):

  ```http
  POST {SPACE_URL}/api/v1/features/{clubId}/padelcloud-reservasOnline?revert=true&consumptionId=04c47c62-…
  x-api-key: {SPACE_API_KEY}
  ```

  → `204` sin cuerpo. Solo funciona durante 24 h; un id desconocido da `404`.
- **No uséis cantidades negativas** para «devolver» consumo: SPACE solo las aplica si la funcionalidad está disponible en ese momento, así que fallan justo cuando el límite está lleno. Para deshacer, `revert`.
- Regla exacta de SPACE: consume si la funcionalidad da `eval: true` **antes** de consumir y cada cantidad positiva cabe en su límite.

## 4. Receta por límite

| Límite | Quién | Cuándo | Cómo |
|---|---|---|---|
| `maxPistas`, `maxFotos` | P2 | Antes de crear una pista o una foto | Pricing token → valor del límite. Si `pistasActuales >= maxPistas` → `403 PLAN_LIMIT_EXCEEDED` |
| `reservasMes` | P3 | Al crear una reserva | Evaluar `reservasOnline` con `{ "padelcloud-reservasMes": 1 }`. `eval: false` → `403 PLAN_LIMIT_EXCEEDED`. Si después falla el guardado → `revert` |
| `antelacionDias` | P3 | Al crear una reserva | Pricing token → valor. Si `inicio` está más lejos → `403 PLAN_LIMIT_EXCEEDED` |
| `torneosMes` | P4 | Al crear un torneo | Evaluar `torneos` con `{ "padelcloud-torneosMes": 1 }`. Si la saga termina en `rechazado` → `revert` |
| `peticionesMinuto` | P1 | En el gateway, por `clubId` | Pricing token → valor (caché de 60 s, §3.2) |

Funcionalidades sin límite (`cancelacionLluvia`, `matchmaking`, `rankingClub`, `destacadoCercania`): evaluar sin cuerpo y mirar `eval`.

**Cancelar no devuelve el cupo.** Una reserva cancelada (por el usuario, por lluvia o por borrar la pista) sigue contando en `reservasMes`, igual que un torneo que se borra después de confirmarse en `torneosMes`. `revert` es solo para deshacer la propia operación cuando falla al guardarse, no para cancelaciones posteriores.

**Renovación de `reservasMes` y `torneosMes`:** SPACE los pone a 0 **cada mes contado desde el alta del contrato** (`resetTimeStamp` del contrato), no el día 1 de cada mes. Así lo recogen `pricing.md` §3 y el customer agreement.

Cada renovación suma un mes **al reset anterior**, no a la fecha de alta, con `addMonths` de `date-fns`, que recorta al último día del mes si el día no existe. Por eso, si el alta es un día 29, 30 o 31, desde el primer mes que no tiene ese día la renovación pasa a ese último día y se queda ahí: un alta el 31 de enero renueva el 28 de febrero, el 28 de marzo, el 28 de abril… (SPACE v1.9.1, [`ContractService.ts`](https://github.com/SCORELabUS/space/blob/v1.9.1/api/src/main/services/ContractService.ts#L1653-L1657) y [`utils/helpers.ts`](https://github.com/SCORELabUS/space/blob/v1.9.1/api/src/main/utils/helpers.ts#L45-L73)). El mock hace lo mismo.

## 5. Contratos (solo Clubes)

### Crear (alta de club)

```http
POST {SPACE_URL}/api/v1/contracts
x-api-key: {SPACE_API_KEY}
Content-Type: application/json

{
  "userContact": { "userId": "{clubId}", "username": "Club Pádel Nervión" },
  "billingPeriod": { "autoRenew": true, "renewalDays": 30 },
  "subscriptionPlans": { "padelcloud": "basico" },
  "subscriptionAddOns": {}
}
```

→ `201` con el contrato:

```json
{
  "userContact": { "userId": "65a000000000000000000001", "username": "Club Pádel Nervión" },
  "billingPeriod": { "startDate": "2026-12-14T16:57:17.141Z", "endDate": "2027-01-13T16:57:17.141Z", "autoRenew": true, "renewalDays": 30 },
  "usageLevels": { "padelcloud": {
    "reservasMes": { "resetTimeStamp": "2027-01-14T16:57:17.145Z", "consumed": 0 },
    "torneosMes": { "resetTimeStamp": "2027-01-14T16:57:17.145Z", "consumed": 0 } } },
  "contractedServices": { "padelcloud": "1.0.0" },
  "subscriptionPlans": { "padelcloud": "basico" },
  "subscriptionAddOns": {},
  "history": [],
  "id": "6b201fed77138a4643b3c07e",
  "contractVersion": "0-977685c50876a008"
}
```

`409` si el club ya tiene contrato · `422` si falta `userContact`.

### Cambiar plan o add-ons

```http
PUT {SPACE_URL}/api/v1/contracts/{clubId}?keepBillingPeriod=true
x-api-key: {SPACE_API_KEY}
Content-Type: application/json

{ "subscriptionPlans": { "padelcloud": "pro" }, "subscriptionAddOns": { "padelcloud": { "packReservas": 1 } } }
```

→ `200` con el contrato actualizado. Sin `keepBillingPeriod=true` SPACE reinicia el periodo de facturación.

> **SPACE aplica el cambio en el momento.** La bajada diferida (bajar de plan o quitar un add-on cuenta desde el mes siguiente) y el `409 PLAN_DOWNGRADE_CONFLICT` los gestiona Clubes en `PUT /clubes/{id}/suscripcion` (`pricing.md` §5). SPACE solo recibe el cambio cuando toca aplicarlo; las subidas se mandan al momento.

- **Para quitar un add-on, no se incluye** (cantidad `0` da error). Sin add-ons: `"subscriptionAddOns": {}`.
- Errores (`400` salvo el plan inexistente, que es `404`), siempre con `errors[].code`:

  | `code` | Cuándo |
  |---|---|
  | `PLAN_NOT_FOUND` | Plan que no existe (`404`) |
  | `ADDON_NOT_AVAILABLE` | Pack en Premium |
  | `QUANTITY_OUT_OF_RANGE` | Cantidad fuera de 1–10 |

  ```json
  { "error": "Invalid subscription: Add-on packPistas is not available for plan premium in the request organization",
    "errors": [ { "code": "ADDON_NOT_AVAILABLE", "service": "padelcloud", "path": "subscriptionAddOns.padelcloud.packPistas", "message": "…" } ] }
  ```

### Consultar y eliminar

- `GET {SPACE_URL}/api/v1/contracts/{clubId}` → `200` con el contrato · `404`.
- `DELETE {SPACE_URL}/api/v1/contracts/{clubId}` → `204` · `404`.

## 6. Errores de SPACE y cómo traducirlos

| SPACE responde | Qué significa | Vuestro servicio responde |
|---|---|---|
| `200` con `eval: true` | Permitido (y consumido, si había `consumptionId`) | Sigue |
| `200` con `eval: false` en una funcionalidad sin límite, o con límite a 0 | El plan no la incluye | `403 FEATURE_NOT_IN_PLAN` |
| `200` con `eval: false`, `limit` > 0 y `used` ≥ `limit` | Límite agotado | `403 PLAN_LIMIT_EXCEEDED` con `details: [{ field: "reservasMes", message: "100/100" }]` |
| `200` con `error.code: "FLAG_NOT_FOUND"` | Id mal escrito | `500 INTERNAL_ERROR` (fallo vuestro, no del usuario) |
| `404` `{ "error": "Contract with userId … not found" }` | El club no tiene contrato | `500 INTERNAL_ERROR` y log (todo club tiene contrato desde el alta) |
| `401` `{ "error": "Invalid Organization API Key" }` o falta la cabecera | API key mal configurada | `500 INTERNAL_ERROR` y log |
| Timeout, `5xx` o circuit breaker abierto | SPACE caído | `503 SERVICE_UNAVAILABLE` con `details: [{ field: "dependency", message: "space" }]` |

Cómo distinguir los dos `403`: si la funcionalidad está desactivada en el plan (`pricingContext.features` a `false` o límite 0), es `FEATURE_NOT_IN_PLAN`; si está activa y se ha llenado el límite, `PLAN_LIMIT_EXCEEDED`.

## 7. Frontend (toggles por plan)

El frontend no habla con SPACE. Lo que necesita (plan del club y funcionalidades activas) le llega de la API de Clubes: `GET /api/v1/clubes/{id}` incluye `plan` y `destacado`, y `GET /api/v1/clubes/{id}/suscripcion` el detalle para el panel del admin.

## 8. Mock de SPACE

Servidor Node en [`mock/`](mock/) con las mismas rutas y respuestas que el SPACE real, para desarrollar y probar sin él. Lee [`PadelCloud.yml`](PadelCloud.yml), así que siempre tiene los mismos planes y límites.

> Comprobado: las 20 peticiones de este documento (evaluaciones, consumos, reversiones, contratos y errores) dan la misma respuesta en el mock y en el SPACE real `1.9.1`. Solo cambian los ids, las fechas y la firma del pricing token.

### En el compose global

`infra/docker-compose.yml` ya incluye [`mock/docker-compose.yml`](mock/docker-compose.yml): con el entorno completo levantado, cada servicio llega al mock en `SPACE_URL=http://space-mock:5403`, con cualquier `SPACE_API_KEY` (por ejemplo `org_dev`). Desde el host escucha en `http://localhost:5403`. El compose del mock no lee `SPACE_API_KEY` de vuestra terminal, así que tenerla exportada (por ejemplo con la clave del SPACE real) no cambia nada; para que el mock acepte solo una clave, levantadlo con `SPACE_MOCK_API_KEY=<clave>`. En la nube no va el mock (sus rutas de control no piden API key): va el SPACE real (B6).

### Añadirlo a vuestro compose

```yaml
space-mock:
  build:
    context: ../..                               # raíz del repo (en infra/docker-compose.yml: ..)
    dockerfile: infra/pricing/mock/Dockerfile
  environment:
    SPACE_API_KEY: org_dev                       # opcional: si se define, solo vale esta clave
```

Y en vuestro servicio: `SPACE_URL=http://space-mock:5403` y `SPACE_API_KEY=org_dev`. Al pasar al SPACE real solo cambian esas dos variables.

Sin Docker: `cd infra/pricing/mock && npm install && npm start` (escucha en `http://localhost:5403`).

### Clubes de prueba

Ya tienen contrato al arrancar:

| `clubId` | Plan | Para probar |
|---|---|---|
| `65a000000000000000000001` | `basico` | Funcionalidad fuera del plan (`torneos`, `cancelacionLluvia`) |
| `65a000000000000000000002` | `pro` | Caso normal |
| `65a000000000000000000003` | `premium` | Valores máximos, `destacadoCercania`, `rankingClub` |
| `65a000000000000000000004` | `basico` + 1 `packPistas` | Límite ampliado por add-on (`maxPistas` 4) |
| `65a000000000000000000005` | `pro` + 1 `packReservas` | Límite ampliado por add-on (`reservasMes` 1.500) |
| `65a000000000000000000006` | `basico` con `reservasMes` a 100/100 | `403 PLAN_LIMIT_EXCEEDED` |

Para clubes vuestros, cread el contrato con `POST /api/v1/contracts` (§5). Los datos viven en memoria: se pierden al reiniciar.

### Rutas de control (no existen en el SPACE real)

| Ruta | Efecto |
|---|---|
| `POST /__mock/down` | Todo responde `503`: para probar vuestro circuit breaker y el `503 SERVICE_UNAVAILABLE` |
| `POST /__mock/up` | Vuelve a funcionar |
| `POST /__mock/reset` | Vuelve a los clubes de prueba y borra consumos |

También se puede arrancar caído con `MOCK_SPACE_DOWN=true`.

> Estas rutas no piden API key: **el mock no se despliega expuesto**, es solo para local y la CI. En la nube va el [SPACE real](#space-real).

### En los tests de componente

En los tests in-process se mockea vuestro propio `src/clients/space.js` (con `jest.mock`), no hace falta el mock de SPACE. El mock sirve para el desarrollo con `docker compose`, los tests out-of-process y los de integración.

### Variables y tests del propio mock

| Variable | Por defecto | Para qué |
|---|---|---|
| `PORT` | `5403` | Puerto; si no es un entero positivo, no arranca |
| `SPACE_API_KEY` | vacía | Si se define, solo vale esa clave; si no, cualquiera no vacía. Con `mock/docker-compose.yml` se le da valor con `SPACE_MOCK_API_KEY` |
| `MOCK_SPACE_DOWN` | `false` | `true` arranca caído |
| `PRICING_FILE` | `infra/pricing/PadelCloud.yml` | Pricing que sirve (en la imagen, `/app/PadelCloud.yml`) |

Desde `infra/pricing/mock/`:

- `npm test` (= `npm run test:component`): tests in-process con supertest. Son los que pasa la CI.
- `npm run test:outofprocess`: contra el contenedor levantado (`docker compose up --build -d`). Usa `SPACE_URL` (por defecto `http://localhost:5403`) y la clave de `SPACE_MOCK_API_KEY` o, si no está, de `SPACE_API_KEY`.

La CI ([`pricing-mock.yml`](../../.github/workflows/pricing-mock.yml)) ejecuta lint, `npm test` y la imagen solo cuando cambia `infra/pricing/mock/` o algún workflow. **Si cambiáis solo `PadelCloud.yml`, no se lanza**: pasad `npm test` en local antes del PR.

## 9. Cambiar el pricing

1. Editar [`PadelCloud.yml`](PadelCloud.yml) y subir `version`.
2. Subirlo a SPHERE como nueva versión: en [la página del pricing](https://sphere.score.us.es/pricings/6aea32f561b075b132487146/padelcloud), «New version». Hace falta ser admin de Grupo-4; un *member* no puede subir pricings a la organización.
3. Cargarlo en el [SPACE real](#space-real): en el panel, organización `fis-2627-g4` → Services Management → PadelCloud, o con `POST /api/v1/services/padelcloud/pricings`. Después, `space-real.js check`.
4. Si cambia un id, plan o add-on: actualizar este README y **avisar a todas las parejas** antes de fusionar.

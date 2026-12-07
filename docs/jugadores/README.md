# Jugadores · decisiones de diseño

> **Pareja dueña:** P1 · Jesús Pons Moris y Esteban López Pérez
>
> Esta carpeta la mantiene solo la pareja dueña. Lo que se decida aquí **prevalece** sobre la propuesta inicial de [CLAUDE.md](../../CLAUDE.md#p1--jugadores).

## 1. Propuesta inicial

Punto de partida: [CLAUDE.md](../../CLAUDE.md#p1--jugadores). Resume aquí lo que se acepta tal cual y lo que se quiere cambiar.

## 2. Decisiones tomadas

| Fecha | Decisión | Alternativas consideradas | Motivo |
|---|---|---|---|
| 2026-12-07 | El par RS256 **de desarrollo** va en `services/jugadores/.env.example` (privada y pública) | Repartir la privada fuera del repo | Que cualquier pareja pueda validar y generar tokens en local sin pedir nada. En producción se usa otro par, solo como secreto del servidor |
| 2026-12-07 | Las claves se leen solo de variables de entorno, en PEM de una línea con `\n` | Ficheros `.pem` montados | Encaja con `.env`, docker compose y los secretos del despliegue sin cambiar código |
| 2026-12-07 | CommonJS + Express 5 + Jest 30 | ESM | Jest con ESM necesita flags experimentales |
| 2026-12-07 | Contraseñas con **scrypt** de `node:crypto` (sal aleatoria de 16 bytes, guardado como `scrypt$<sal>$<hash>`; comparación con `timingSafeEqual`). Mínimo 8 caracteres | bcrypt / bcryptjs | Sin dependencias nativas que compilar en la imagen alpine; scrypt es uno de los algoritmos que recomienda OWASP |
| 2026-12-07 | En el registro (`POST /jugadores`, público) se elige `rol`: `jugador` (por defecto) o `admin_club`. El `clubId` **nunca** viene del cuerpo: lo asigna el evento `club.creado` | Solo registrar jugadores | El administrador se registra antes de dar de alta su club (flujo «Alta de club» de comunicacion.md) |
| 2026-12-07 | `elo`, `rol`, `clubId`, `id` y fechas se ignoran si vienen en el cuerpo (en `PUT` tampoco se puede cambiar el `rol`) | Rechazarlos con 400 | comunicacion.md §2: los campos que calcula el servidor se ignoran. Cambiar de rol con un `PUT` sería una escalada de privilegios |
| 2026-12-07 | `PUT` reemplaza los campos editables (`nombre`, `email`, `nivel`, `posicion`, `ciudad`, `disponibilidad`): los opcionales que no se envían vuelven a su valor por defecto. `password` es opcional en el `PUT`: si viene, se cambia | Actualización parcial | Semántica REST estricta (CLAUDE.md §9). No hay que reenviar la contraseña en cada edición del perfil |
| 2026-12-07 | Solo el propio jugador edita o borra su perfil (`403 FORBIDDEN`). Orden de comprobación: token (401) → formato del id (400) → propietario (403) → existencia (404) | 404 antes que 403 | No se consulta la BD para peticiones sobre perfiles ajenos |
| 2026-12-07 | El `email` solo aparece en las respuestas sobre el propio perfil; en el listado y en los perfiles de otros se omite. `passwordHash` no sale nunca | Devolverlo siempre | Es un dato personal y no lo necesita nadie más |
| 2026-12-07 | `GET /jugadores`: `nivel` exacto, `ciudad` sin distinguir mayúsculas ni tildes (collation `es`, fuerza 1), orden por nombre, `limit`/`offset` con `X-Total-Count` | Filtros por rango de nivel | El contrato de CLAUDE.md §5 solo pide `nivel` y `ciudad`. «cadiz» encuentra «Cádiz» |
| 2026-12-07 | `disponibilidad`: franjas `{ dias: [1..7], apertura: "HH:MM", cierre: "HH:MM" }` (1 = lunes), con `cierre` posterior a `apertura` | Texto libre | El mismo formato que el `horario` de Clubes ([docs/clubes](../clubes/README.md)) |
| 2026-12-07 | En los errores de validación, `details[].field` es la ruta completa del campo (`disponibilidad.0.cierre`) | Solo el nombre (`cierre`) | El frontend sabe qué franja marcar |

## Claves y tokens de desarrollo (para todas las parejas)

- **Validar tokens en vuestro servicio:** copiad `JWT_PUBLIC_KEY` de [`services/jugadores/.env.example`](../../services/jugadores/.env.example) a vuestro `.env`. Viene en una línea con `\n`: convertidlo con `value.replace(/\\n/g, '\n')` antes de pasarlo a `jwt.verify(token, key, { algorithms: ['RS256'], issuer: 'padelcloud-jugadores' })`.
- **Generar un token de prueba** (2 h de validez), desde `services/jugadores/` con `cp .env.example .env` y `npm ci` hechos:

  ```bash
  npm run -s token                                # jugador con id aleatorio
  npm run -s token -- admin_club <clubId>         # admin de ese club
  npm run -s token -- jugador _ <jugadorId>       # jugador concreto (el clubId se ignora)
  ```

- **En vuestros tests** no hace falta esta clave: generad un par en memoria con `crypto.generateKeyPairSync('rsa', …)` (ver [`tests/setup.js`](../../services/jugadores/tests/setup.js)).
- **Mongo en memoria con Jest:** el driver 7.x de MongoDB necesita `mongoose.connect(uri, { runtimeAdapters: { os: require('node:os') } })` dentro de Jest (ver [`tests/helpers/db.js`](../../services/jugadores/tests/helpers/db.js)).

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

Estado actual (diciembre 2026):

- Modelo `Jugador` con validación Mongoose ([src/models/jugador.js](../../services/jugadores/src/models/jugador.js)): email único, `nivel` 1–7, `elo` 1500 inicial, franjas de disponibilidad.
- CRUD de `/api/v1/jugadores` ([rutas](../../services/jugadores/src/routes/v1/jugadores.js) · [controlador](../../services/jugadores/src/controllers/jugadores.js) · [lógica](../../services/jugadores/src/services/jugadores.js)): `POST` público (201 + `Location`, 409 `EMAIL_ALREADY_EXISTS`), `GET` con filtros y paginación, `GET /{id}`, `PUT` y `DELETE` con JWT.
- Tests de componente en [tests/component/jugadores.test.js](../../services/jugadores/tests/component/jugadores.test.js).
- **Pendiente:** `POST /auth/login`, `openapi.yaml` + `/api/v1/docs`, publicar `jugador.*` al crear, editar y borrar (cuando P3 tenga RabbitMQ en el compose).

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

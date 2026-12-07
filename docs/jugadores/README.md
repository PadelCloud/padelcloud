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

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

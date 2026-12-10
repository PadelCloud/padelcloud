# Ranking (serverless) · decisiones de diseño

> **Pareja dueña:** P4 · Jesús Villalba y Juan Ramírez
>
> Esta carpeta la mantiene solo la pareja dueña. Lo que se decida aquí **prevalece** sobre la propuesta inicial de [CLAUDE.md](../../CLAUDE.md#p4--partidostorneos--ranking).

## 1. Propuesta inicial

Punto de partida: [CLAUDE.md](../../CLAUDE.md#p4--partidostorneos--ranking). Resume aquí lo que se acepta tal cual y lo que se quiere cambiar.

## 2. Decisiones tomadas

| Fecha | Decisión | Alternativas consideradas | Motivo |
|---|---|---|---|
| 2026-12-10 | Datos de la Lambda en **MongoDB Atlas**: base `ranking` propia en el cluster de P4, con un usuario que solo tiene permisos sobre ella (Partidos usa otra base y otro usuario). La conexión se abre fuera del handler y se reutiliza entre invocaciones | DynamoDB | Mismo Mongoose y mismos tests con `mongodb-memory-server` que Partidos. Filtrar por `ciudad`/`categoria`, ordenar por `elo` y contar para `X-Total-Count` es directo; en DynamoDB exigiría índices secundarios y el total no sale barato. Idempotencia con índice único en `partidosProcesados.partidoId`. Como cada servicio tiene su propia `MONGO_URL`, no hay que coordinarlo con otras parejas. Contrapartida: las IPs de la Lambda cambian, así que Atlas admite `0.0.0.0/0` con usuario y contraseña fuertes |
| 2026-12-10 | Tramos de `categoria` por `nivel` (intervalos semiabiertos): `1a` ≥ 5.5 · `2a` [4.5, 5.5) · `3a` [3.5, 4.5) · `4a` [2.5, 3.5) · `5a` < 2.5 | 3 o 4 tramos · calcularla por ELO | Formato `"3a"` como en comunicacion.md §7.5. Jugadores admite cualquier `nivel` entre 1 y 7 y su frontend ofrece pasos de 0,5: los cortes caen en esos pasos y los intervalos semiabiertos cubren cualquier decimal. Sale del nivel declarado, no del ELO, como dice el contrato; la Lambda la recalcula en cada `POST /elo` con el nivel recibido. Tests de los límites 1.0, 2.5, 3.5, 4.5, 5.5 y 7.0 |
| 2026-12-10 | Un jugador que aún no está en la base de la Lambda empieza con **ELO 1500** | Empezar en 1000 o según el nivel | Es el `elo` inicial con el que Jugadores crea los perfiles ([docs/jugadores §3](../jugadores/README.md#3-desarrollo-final)): un único valor de partida en toda la app |

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

# APIs externas · Nominatim (OpenStreetMap) + Cloudflare R2

## 1. Nominatim · geocoding de la dirección del club (A5)

Sustituye a Google Maps Geocoding, que era lo previsto. El motivo está en la decisión del 2026-12-16 de [README.md](README.md#2-decisiones-tomadas).

### Ficha técnica

| | |
|---|---|
| Proveedor / API | Nominatim, el geocoder de OpenStreetMap. Instancia pública de la OSMF: `https://nominatim.openstreetmap.org` |
| Uso en PadelCloud | Convertir la dirección del club en coordenadas (`geo`) al darlo de alta y al cambiar su dirección. De `geo` dependen `?cerca=` (A6), la `PistaMV` de Reservas y el job de lluvia, que consulta el tiempo en esas coordenadas |
| Endpoints usados | `GET /search?q=<direccion>&format=jsonv2&limit=1&countrycodes=es`. Devuelve una lista (vacía si no encuentra nada) con `lat` y `lon` **como texto** |
| Autenticación | Ninguna: no hay API key. La política exige un `User-Agent` que identifique la aplicación (`PadelCloud-clubes (+https://github.com/PadelCloud/padelcloud)`) |
| Límites de uso | Como mucho **1 petición/s** por aplicación, sin usos intensivos. **Hay que cachear los resultados**: repetir la misma consulta puede acabar en bloqueo. Prohíbe el autocompletado y las consultas sistemáticas. Desaconseja las peticiones periódicas desde apps; las nuestras son puntuales, una por alta o cambio de dirección |
| Cómo lo cumplimos | Caché en memoria de 30 días (1 día si no la encuentra), rate limit de 1 petición/s y una búsqueda a la vez con `bottleneck`, y circuit breaker con `opossum` ([geocoding.js](../../services/clubes/src/clients/geocoding.js)). Atribución «© OpenStreetMap» en el mapa del listado ([ClubMap.jsx](../../frontend/src/features/clubes/components/ClubMap.jsx)) |
| Formato y SLA | JSON. **Sin SLA**: corre en servidores donados con capacidad limitada, y la OSMF puede cambiar la política o retirar el acceso sin aviso. Si pasa, `GEOCODING_URL` permite apuntar a otro servidor compatible con Nominatim (uno propio) sin tocar código |
| Datos y licencia | ODbL. La atribución es obligatoria |
| Documentación | API: <https://nominatim.org/release-docs/latest/api/Search/> · Política de uso: <https://operations.osmfoundation.org/policies/nominatim/> |

### Estimación de uso

Solo se geocodifica al dar de alta un club y al cambiar su dirección. Leer, listar o buscar clubes no llama a Nominatim.

| Supuesto (primer año) | Valor |
|---|---|
| Clubes dados de alta | ~50 al mes (600 al año) |
| Cambios de dirección | ~20 al mes |
| Reintentos por direcciones mal escritas | ×2 |
| **Peticiones a Nominatim** | **~150 al mes (~5 al día)**, menos con la caché |
| Pico | Unas pocas por minuto, muy por debajo de 1 por segundo |

### Análisis de la suscripción óptima

Precios consultados el 2026-12-16 en la web de cada proveedor.

| Plan del proveedor | Precio | Cuota incluida | ¿Cubre nuestro uso? |
|---|---|---|---|
| **Nominatim público (OSMF)** | 0 € | Sin cuota fija; 1 petición/s como máximo | **Sí**: ~5 peticiones al día. Sin SLA |
| LocationIQ Free | 0 $ | 5.000/día, 2 peticiones/s | Sí, pero solo permite cachear 48 h en el plan gratuito y exige enlace a LocationIQ. Pide clave |
| Geoapify Free | 0 $ | 3.000 créditos/día, 5 peticiones/s | Sí; uso comercial con atribución. Pide clave. El SLA (99,5 %) solo está en los planes de pago, desde 59 $/mes |
| OpenCage X-Small | 45 €/mes | 10.000/día, 15 peticiones/s | Sí, de sobra; permite guardar los resultados para siempre. Su plan gratuito es solo para pruebas. Pide clave |
| Google Maps Geocoding (pago por uso) | 10.000 gratis al mes; después 5 $ por cada 1.000 | — | Sí, dentro de lo gratuito. Pide clave y una cuenta de facturación, y solo deja cachear las coordenadas 30 días |

**Elegido: Nominatim público, 0 €.** Nuestro uso es cientos de veces menor que cualquier cuota y no necesita clave, así que funciona igual en local, en el compose global y en la nube. El riesgo es que no tiene SLA. Lo cubren el circuit breaker (si cae, `503` y no se guarda nada) y la caché (las direcciones ya buscadas no dependen de él).

**Cuándo cambiar:** si se pasara de ~1 alta por segundo sostenida, o si la OSMF retirara el acceso. El siguiente paso es Geoapify Free (gratis, 5 peticiones/s y uso comercial con atribución). Si hiciera falta un SLA, Geoapify de pago (99,5 %, desde 59 $/mes). Cualquiera de los dos pide añadir su clave al cliente.

## 2. Cloudflare R2 · fotos del club (B8)

### Ficha técnica

| | |
|---|---|
| Proveedor / API | Cloudflare R2, con su API compatible con S3 ([R2.md](R2.md)) |
| Uso en PadelCloud | |
| Endpoints usados | |
| Autenticación | |
| Límites de uso (cuota, rate limit) | |
| Formato y SLA | |
| Enlace a la documentación | |

### Análisis de la suscripción óptima

| Plan del proveedor | Precio | Cuota incluida | ¿Cubre nuestro uso? |
|---|---|---|---|
| | | | |

Estimación de uso (peticiones/mes según usuarios y planes de PadelCloud) y plan elegido con su justificación.

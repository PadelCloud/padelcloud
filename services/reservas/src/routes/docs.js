// Documentación de la API: Swagger UI en /api/v1/docs y la especificación en
// /api/v1/docs/openapi.json. El gateway la publica en /api/v1/docs/reservas/ (docs/infra/README.md).
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');

const spec = YAML.parse(fs.readFileSync(path.join(__dirname, '../../openapi.yaml'), 'utf8'));

const router = express.Router();
router.get('/openapi.json', (req, res) => res.json(spec));
router.use(swaggerUi.serve, swaggerUi.setup(spec));

module.exports = router;

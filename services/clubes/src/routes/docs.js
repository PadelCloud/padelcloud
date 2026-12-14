const fs = require('node:fs');
const path = require('node:path');
const { Router } = require('express');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');

const spec = YAML.parse(fs.readFileSync(path.join(__dirname, '../../openapi.yaml'), 'utf8'));

const router = Router();

// El gateway lee /openapi.json para publicar la documentación en /api/v1/docs/clubes/.
router.get('/openapi.json', (req, res) => res.json(spec));
router.use(swaggerUi.serve, swaggerUi.setup(spec));

module.exports = router;

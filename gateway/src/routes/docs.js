const express = require('express');
const swaggerUi = require('swagger-ui-express');
const config = require('../config');

const swaggerUrls = config.services
  .filter((service) => service.url)
  .map((service) => ({ name: service.name, url: `${service.docsPrefix}/openapi.json` }));

const router = express.Router();

for (const service of config.services) {
  router.get(`/${service.name}`, (req, res) => res.redirect(301, `${service.docsPrefix}/`));
}
router.use(swaggerUi.serve);
router.get('/', swaggerUi.setup(null, { swaggerUrls, customSiteTitle: 'PadelCloud · API' }));

module.exports = router;

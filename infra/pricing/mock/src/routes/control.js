const express = require('express');

/** Routes the real SPACE does not have: they only exist to drive the mock from tests. */
module.exports = function controlRouter({ state, store }) {
  const router = express.Router();
  router.post('/down', (_req, res) => {
    state.down = true;
    res.status(204).end();
  });
  router.post('/up', (_req, res) => {
    state.down = false;
    res.status(204).end();
  });
  router.post('/reset', (_req, res) => {
    store.reset();
    res.status(204).end();
  });
  return router;
};

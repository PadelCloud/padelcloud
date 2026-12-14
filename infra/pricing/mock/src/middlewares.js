/** Same 401 bodies as SPACE. Any non-empty key is valid unless SPACE_API_KEY is set. */
function requireApiKey(expected) {
  return (req, res, next) => {
    const key = req.get('x-api-key');
    if (!key) {
      return res.status(401).json({ error: 'API Key not found. Please ensure to add an API Key as value of the "x-api-key" header.' });
    }
    if (expected && key !== expected) return res.status(401).json({ error: 'Invalid Organization API Key' });
    return next();
  };
}

/** Simulates SPACE being down: every route answers 503 until /__mock/up. */
function failWhenDown(state) {
  return (_req, res, next) => {
    if (state.down) return res.status(503).json({ error: 'SPACE mock is down (POST /__mock/up to restore it)' });
    return next();
  };
}

function findContract(store) {
  return (req, res, next) => {
    const contract = store.get(req.params.userId);
    if (!contract) return res.status(404).json({ error: `Contract with userId ${req.params.userId} not found` });
    req.contract = contract;
    return next();
  };
}

module.exports = { requireApiKey, failWhenDown, findContract };

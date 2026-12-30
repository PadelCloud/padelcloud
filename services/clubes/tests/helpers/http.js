// Peticiones HTTP reales contra un servicio levantado (tests out-of-process y de integración).
function client(baseUrl) {
  async function request(method, path, { token, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(baseUrl + path, { method, headers, body: body && JSON.stringify(body) });
    const text = await res.text();
    // `headers` como objeto, igual que en supertest: así sirve el mismo expectError.
    return { status: res.status, headers: Object.fromEntries(res.headers), body: text ? JSON.parse(text) : null };
  }

  return {
    get: (path, options) => request('GET', path, options),
    post: (path, options) => request('POST', path, options),
    put: (path, options) => request('PUT', path, options),
    delete: (path, options) => request('DELETE', path, options),
  };
}

module.exports = { client };

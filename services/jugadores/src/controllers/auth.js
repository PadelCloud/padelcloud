const service = require('../services/auth');
const { AppError } = require('../middlewares/errors');

function credentials(body) {
  const details = ['email', 'password']
    .filter((field) => typeof body?.[field] !== 'string' || !body[field].trim())
    .map((field) => ({ field, message: 'Es obligatorio' }));
  if (details.length) throw new AppError(400, 'VALIDATION_ERROR', 'Faltan las credenciales', details);
  return body;
}

async function login(req, res) {
  const { email, password } = credentials(req.body);
  const token = await service.login(email, password);
  if (!token) throw new AppError(401, 'INVALID_CREDENTIALS', 'Email o contraseña incorrectos');
  res.json({ token });
}

async function refresh(req, res) {
  const token = await service.refresh(req.user.id);
  if (!token) throw new AppError(401, 'UNAUTHORIZED', 'La cuenta ya no existe');
  res.json({ token });
}

module.exports = { login, refresh };

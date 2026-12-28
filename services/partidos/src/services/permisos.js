const AppError = require('../errors/AppError');

/** Un `admin_club` solo gestiona lo de su club (comunicacion.md §5). Uno sin club todavía no gestiona nada. */
const esAdminDelClub = (clubId, usuario) =>
  usuario.rol === 'admin_club' && usuario.clubId !== null && String(clubId) === usuario.clubId;

const prohibido = (message) => new AppError(403, 'FORBIDDEN', message);

module.exports = { esAdminDelClub, prohibido };

function authenticate(req, res, next) {
  next();
}

function requireRole() {
  return (req, res, next) => next();
}

function requireClubOwner(req, res, next) {
  next();
}

module.exports = { authenticate, requireRole, requireClubOwner };

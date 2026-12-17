const { Router } = require('express');
const { authenticate, requireClubOwner } = require('../../middlewares/auth');
const suscripcion = require('../../controllers/suscripcion');

// /clubes/:id/suscripcion (B7). Solo el admin_club dueño del club, también para leerla.
const router = Router({ mergeParams: true });
const owner = [authenticate, requireClubOwner];

router.get('/', owner, suscripcion.get);
router.put('/', owner, suscripcion.replace);

module.exports = router;

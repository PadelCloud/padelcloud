const { Router } = require('express');
const { authenticate, requireClubOwner } = require('../../middlewares/auth');
const { requireLimit } = require('../../middlewares/plan');
const paginate = require('../../middlewares/pagination');
const pistas = require('../../controllers/pistas');

// /clubes/:id/pistas. Leer es público: Reservas pide la pista sin pasar por el gateway (comunicacion.md §7.3).
// Escribir, solo el admin_club dueño del club.
const router = Router({ mergeParams: true });
const owner = [authenticate, requireClubOwner];

router.get('/', paginate, pistas.list);
router.get('/:pistaId', pistas.get);
router.post('/', owner, pistas.validateBody, requireLimit('maxPistas', pistas.countOfClub), pistas.create);
router.put('/:pistaId', owner, pistas.validateBody, pistas.replace);
router.delete('/:pistaId', owner, pistas.remove);

module.exports = router;

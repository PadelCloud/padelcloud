const { Router } = require('express');
const { authenticate, requireClubOwner } = require('../../middlewares/auth');
const { requireLimit } = require('../../middlewares/plan');
const fotos = require('../../controllers/fotos');

// /clubes/:id/fotos. Leer es público, como la ficha del club; subir y borrar, solo el admin_club dueño.
const router = Router({ mergeParams: true });
const owner = [authenticate, requireClubOwner];

router.get('/', fotos.list);
router.get('/:fotoId', fotos.get);
router.post('/', owner, fotos.validateBody, requireLimit('maxFotos', fotos.countOfClub), fotos.create);
router.delete('/:fotoId', owner, fotos.remove);

module.exports = router;

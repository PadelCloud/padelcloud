const { Router } = require('express');
const { authenticate, requireRol } = require('../../middlewares/auth');
const controller = require('../../controllers/partidos');

const router = Router();
router.use(authenticate);

// Solo un jugador abre partidos, desde una reserva suya (docs/partidos §2).
router.post('/', requireRol('jugador'), controller.abrir);
router.get('/', controller.listar);
router.get('/:id', controller.obtener);
router.put('/:id', controller.reemplazar);
router.delete('/:id', controller.borrar);

module.exports = router;

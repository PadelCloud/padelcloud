const { Router } = require('express');
const { authenticate, requireRol } = require('../../middlewares/auth');
const controller = require('../../controllers/torneos');

const router = Router();
router.use(authenticate);

// Cualquiera con JWT ve los torneos; solo el admin_club de su club los crea y gestiona (docs/partidos «Torneos»).
router.get('/', controller.listar);
router.get('/:id', controller.obtener);
router.post('/', requireRol('admin_club'), controller.crear);
router.put('/:id', requireRol('admin_club'), controller.reemplazar);
router.delete('/:id', requireRol('admin_club'), controller.borrar);

module.exports = router;

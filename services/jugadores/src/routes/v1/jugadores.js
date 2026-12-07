const express = require('express');
const controller = require('../../controllers/jugadores');
const { requireAuth } = require('../../middlewares/auth');
const { AppError } = require('../../middlewares/errors');

const OBJECT_ID = /^[0-9a-f]{24}$/i;

function validateId(req, res, next) {
  if (OBJECT_ID.test(req.params.id)) return next();
  return next(
    new AppError(400, 'INVALID_ID', 'El identificador no tiene un formato válido', [
      { field: 'id', message: 'Debe ser un ObjectId de 24 caracteres hexadecimales' },
    ])
  );
}

const router = express.Router();

router.route('/').post(controller.create).get(requireAuth, controller.list);
router
  .route('/:id')
  .all(requireAuth, validateId)
  .get(controller.get)
  .put(controller.update)
  .delete(controller.remove);

module.exports = router;

const { Router } = require('express');
const clubes = require('../../controllers/clubes');
const { authenticate, requireRole, requireClubOwner } = require('../../middlewares/auth');
const paginate = require('../../middlewares/pagination');

// Los GET son públicos (comunicacion.md §5); escribir solo puede el admin_club, y en su club.
const router = Router();

router.get('/', paginate, clubes.list);
router.post('/', authenticate, requireRole('admin_club'), clubes.create);
router.get('/:id', clubes.get);
router.put('/:id', authenticate, requireClubOwner, clubes.replace);
router.delete('/:id', authenticate, requireClubOwner, clubes.remove);

module.exports = router;

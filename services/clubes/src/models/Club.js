const mongoose = require('mongoose');

// Lo mínimo para comprobar quién es el dueño (A2). El resto de campos llega con A4.
const clubSchema = new mongoose.Schema(
  {
    adminId: { type: mongoose.Schema.Types.ObjectId, required: [true, 'Es obligatorio'] },
  },
  { collection: 'clubes' },
);

module.exports = mongoose.model('Club', clubSchema);

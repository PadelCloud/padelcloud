const config = require('./config');
const app = require('./app');

app.listen(config.port, () => console.log(`gateway escuchando en el puerto ${config.port}`));

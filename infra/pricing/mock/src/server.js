const { createApp } = require('./app');

const port = Number(process.env.PORT) || 5403;

createApp().listen(port, () => {
  console.log(`SPACE mock listening on http://localhost:${port}/api/v1`);
});

const { initialize } = require('./data');
const express = require('express');
const routes = require('./routes');

const app = express();
app.use('/api', require('./admin'));
app.use(routes);

const port = Number(process.env.PORT || 3000);
initialize().then(() => {
  app.listen(port, () => console.log(`AdoUpdater listening on port ${port}`));
}).catch(error => {
  console.error('PostgreSQL startup failed:', error.code || error.message);
  process.exit(1);
});

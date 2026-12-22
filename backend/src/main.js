
const { initialize } = require('./data');
const express = require('express');
const routes = require('./routes');
const cors = require('cors');


try {
  require('./tokens').load(process.env.CREDENTIAL_KEY_PATH);
} catch {
  console.error('Set CREDENTIAL_KEY_PATH to a readable 32-byte key file.');
  process.exit(1);
}

const app = express();

// Enable CORS for all origins and routes
app.use(cors());

app.use('/api', require('./admin'));
app.use(routes);

const port = Number(process.env.PORT || 3000);
initialize().then(() => {
  const { cleanup } = require('./overview');
  cleanup();
  setInterval(cleanup, 86400000).unref();
  app.listen(port, () => console.log(`AdoUpdater listening on port ${port}`));
}).catch(error => {
  console.error('PostgreSQL startup failed:', error.code || error.message);
  process.exit(1);
});

const router = require('express').Router();
const { getRelease } = require('./helpers');

router.get('/release', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const event = {};
  try {
    const { status, body } = await getRelease(req.query.name, event);
    res.status(status).json(body);
    event.status = status;
  } finally {
    require('./overview').record(event, req.query.name);
  }
});

module.exports = router;

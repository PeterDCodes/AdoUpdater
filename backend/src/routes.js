const router = require('express').Router();
const { getRelease } = require('./helpers');

router.get('/release', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { status, body } = await getRelease(req.query.name);
  res.status(status).json(body);
});

module.exports = router;

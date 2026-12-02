const express = require('express');
const { getNearbyData, calculateContextualRisk } = require('../controllers/riskController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/nearby', protect, getNearbyData);
router.get('/evaluate', protect, calculateContextualRisk);

module.exports = router;

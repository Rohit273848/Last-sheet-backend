const express = require("express");
const {
  getLearningProgress,
  setLearningItem,
  setLearningBatch,
  getLearningSummary,
} = require("../controllers/learningController");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

router.get("/", getLearningProgress);
router.get("/summary", getLearningSummary);
router.put("/", setLearningItem);
router.put("/batch", setLearningBatch);

module.exports = router;

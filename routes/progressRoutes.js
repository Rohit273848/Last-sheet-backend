const express = require("express");
const {
  getAllProgress,
  getQuestionProgress,
  attemptQuestion,
  solveQuestion,
} = require("../controllers/progressController");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

router.get("/", getAllProgress);
router.get("/:questionId", getQuestionProgress);
router.post("/attempt", attemptQuestion);
router.post("/solve", solveQuestion);

module.exports = router;

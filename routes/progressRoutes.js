const express = require("express");
const {
  getAllProgress,
  getQuestionProgress,
  attemptQuestion,
  solveQuestion,
  resetQuestion,
} = require("../controllers/progressController");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

router.get("/", getAllProgress);
router.get("/:questionId", getQuestionProgress);
router.post("/attempt", attemptQuestion);
router.post("/solve", solveQuestion);
router.post("/reset", resetQuestion);

module.exports = router;

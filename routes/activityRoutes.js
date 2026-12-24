const express = require("express");
const {
  createActivity,
  getActivities,
  getActivitySummary,
} = require("../controllers/activityController");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

router.get("/summary", getActivitySummary);
router.get("/", getActivities);
router.post("/", createActivity);

module.exports = router;

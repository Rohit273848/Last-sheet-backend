const UserProgress = require("../models/UserProgress");
const {
  recordAttempt,
  recordSolve,
  recordReset,
  computeDashboardStats,
} = require("../services/progressService");

const VALID_DIFFICULTIES = new Set(["Basic", "Easy", "Medium", "Hard", "Unknown"]);

function normalizeQuestionId(raw) {
  const value = String(raw ?? "").trim();
  return value.length > 0 && value.length <= 100 ? value : null;
}

function normalizeDifficulty(raw) {
  if (!raw) return "Unknown";
  const value = String(raw).trim();
  return VALID_DIFFICULTIES.has(value) ? value : "Unknown";
}

async function getAllProgress(req, res, next) {
  try {
    const progress = await UserProgress.find({ userId: req.user.id })
      .sort({ updatedAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: progress.length,
      progress,
    });
  } catch (err) {
    next(err);
  }
}

async function getQuestionProgress(req, res, next) {
  try {
    const questionId = normalizeQuestionId(req.params.questionId);
    if (!questionId) {
      return res.status(400).json({
        success: false,
        message: "Valid questionId is required",
      });
    }

    const progress = await UserProgress.findOne({
      userId: req.user.id,
      questionId,
    }).lean();

    if (!progress) {
      return res.status(404).json({
        success: false,
        message: "No progress record found for this question",
      });
    }

    return res.status(200).json({
      success: true,
      progress,
    });
  } catch (err) {
    next(err);
  }
}

async function attemptQuestion(req, res, next) {
  try {
    const questionId = normalizeQuestionId(req.body.questionId);
    if (!questionId) {
      return res.status(400).json({
        success: false,
        message: "questionId is required",
      });
    }

    const topic = req.body.topic ? String(req.body.topic).trim().slice(0, 120) : undefined;
    const difficulty = normalizeDifficulty(req.body.difficulty);
    const outcome = req.body.outcome === "failed" ? "failed" : "attempted";

    const result = await recordAttempt({
      userId: req.user.id,
      questionId,
      topic,
      difficulty,
      outcome,
    });

    return res.status(200).json({
      success: true,
      message: "Question attempt recorded",
      progress: result.progress,
      activity: result.activity,
    });
  } catch (err) {
    next(err);
  }
}

async function solveQuestion(req, res, next) {
  try {
    const questionId = normalizeQuestionId(req.body.questionId);
    if (!questionId) {
      return res.status(400).json({
        success: false,
        message: "questionId is required",
      });
    }

    const topic = req.body.topic ? String(req.body.topic).trim().slice(0, 120) : undefined;
    const difficulty = normalizeDifficulty(req.body.difficulty);

    const result = await recordSolve({
      userId: req.user.id,
      questionId,
      topic,
      difficulty,
    });

    return res.status(200).json({
      success: true,
      message: result.alreadySolved
        ? "Question was already solved; attempt count updated"
        : "Question marked as solved",
      progress: result.progress,
      activity: result.activity,
    });
  } catch (err) {
    next(err);
  }
}

async function resetQuestion(req, res, next) {
  try {
    const questionId = normalizeQuestionId(req.body.questionId);
    if (!questionId) {
      return res.status(400).json({
        success: false,
        message: "questionId is required",
      });
    }

    const progress = await recordReset({
      userId: req.user.id,
      questionId,
    });

    return res.status(200).json({
      success: true,
      message: "Question status reset to not started",
      progress,
    });
  } catch (err) {
    next(err);
  }
}

async function getDashboard(req, res, next) {
  try {
    let totalQuestions = null;
    if (req.query.totalQuestions !== undefined) {
      const parsed = Number(req.query.totalQuestions);
      if (!Number.isInteger(parsed) || parsed < 0) {
        return res.status(400).json({
          success: false,
          message: "totalQuestions must be a non-negative integer",
        });
      }
      totalQuestions = parsed;
    }

    const stats = await computeDashboardStats({
      userId: req.user.id,
      totalQuestions,
    });

    return res.status(200).json({
      success: true,
      dashboard: stats,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getAllProgress,
  getQuestionProgress,
  attemptQuestion,
  solveQuestion,
  resetQuestion,
  getDashboard,
};

const mongoose = require("mongoose");
const UserProgress = require("../models/UserProgress");
const UserActivity = require("../models/UserActivity");
const Bookmark = require("../models/Bookmark");
const LearningProgress = require("../models/LearningProgress");
const { buildLearningSummary } = require("../controllers/learningController");

const MS_PER_DAY = 24 * 60 * 60 * 1000;
let warnedStandaloneFallback = false;

function toUtcDateKey(date) {
  return date.toISOString().slice(0, 10);
}

function dateKeyToDayIndex(dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / MS_PER_DAY);
}

/**
 * Runs multi-document writes inside a MongoDB transaction (supported on Atlas).
 * Falls back cleanly on standalone local MongoDB instances that don't support transactions.
 */
async function runAtomic(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err) {
    const isStandaloneError =
      err.code === 20 ||
      (typeof err.message === "string" &&
        err.message.includes("Transaction numbers are only allowed"));

    if (!isStandaloneError) {
      throw err;
    }

    if (!warnedStandaloneFallback) {
      console.warn(
        "MongoDB instance does not support transactions; running writes without a transaction."
      );
      warnedStandaloneFallback = true;
    }

    return work(null);
  } finally {
    await session.endSession();
  }
}

function sessionOpt(session) {
  return session ? { session } : {};
}

async function recordAttempt({ userId, questionId, topic, difficulty, outcome }) {
  const now = new Date();
  const normalizedTopic = topic || "General";
  const normalizedDifficulty = difficulty || "Unknown";
  const activityType = outcome === "failed" ? "question_failed" : "question_attempted";

  return runAtomic(async (session) => {
    const opts = sessionOpt(session);
    let progress = await UserProgress.findOne({ userId, questionId }, null, opts);

    if (!progress) {
      progress = new UserProgress({
        userId,
        questionId,
        topic: normalizedTopic,
        difficulty: normalizedDifficulty,
        status: "attempted",
        attempts: 1,
        firstAttemptedAt: now,
        lastAttemptedAt: now,
        solvedAt: null,
      });
    } else {
      // Never overwrite a solved status back to attempted
      if (progress.status !== "solved") {
        progress.status = "attempted";
      }
      progress.attempts += 1;
      if (!progress.firstAttemptedAt) {
        progress.firstAttemptedAt = now;
      }
      progress.lastAttemptedAt = now;
      if (topic) progress.topic = normalizedTopic;
      if (difficulty && difficulty !== "Unknown") progress.difficulty = normalizedDifficulty;
    }

    await progress.save(opts);

    const [activity] = await UserActivity.create(
      [
        {
          userId,
          type: activityType,
          resourceId: questionId,
          topic: progress.topic,
          metadata: {
            attempts: progress.attempts,
            status: progress.status,
          },
          createdAt: now,
        },
      ],
      opts
    );

    return { progress, activity };
  });
}

async function recordSolve({ userId, questionId, topic, difficulty }) {
  const now = new Date();
  const normalizedTopic = topic || "General";
  const normalizedDifficulty = difficulty || "Unknown";

  return runAtomic(async (session) => {
    const opts = sessionOpt(session);
    let progress = await UserProgress.findOne({ userId, questionId }, null, opts);
    const wasAlreadySolved = Boolean(progress && progress.status === "solved");

    if (!progress) {
      progress = new UserProgress({
        userId,
        questionId,
        topic: normalizedTopic,
        difficulty: normalizedDifficulty,
        status: "solved",
        attempts: 1,
        firstAttemptedAt: now,
        lastAttemptedAt: now,
        solvedAt: now,
      });
    } else {
      progress.status = "solved";
      progress.attempts += 1;
      if (!progress.firstAttemptedAt) {
        progress.firstAttemptedAt = now;
      }
      progress.lastAttemptedAt = now;
      if (!progress.solvedAt) {
        progress.solvedAt = now;
      }
      if (topic) progress.topic = normalizedTopic;
      if (difficulty && difficulty !== "Unknown") progress.difficulty = normalizedDifficulty;
    }

    await progress.save(opts);

    let activity = null;
    if (!wasAlreadySolved) {
      [activity] = await UserActivity.create(
        [
          {
            userId,
            type: "question_solved",
            resourceId: questionId,
            topic: progress.topic,
            metadata: {
              attempts: progress.attempts,
              difficulty: progress.difficulty,
            },
            createdAt: now,
          },
        ],
        opts
      );
    }

    return { progress, activity, alreadySolved: wasAlreadySolved };
  });
}

async function recordReset({ userId, questionId }) {
  const progress = await UserProgress.findOne({ userId, questionId });
  if (!progress) {
    return null;
  }

  progress.status = "not_started";
  progress.solvedAt = null;
  await progress.save();
  return progress;
}

function calculateStreaks(studyActivityDates) {
  if (!studyActivityDates.length) {
    return { currentStreak: 0, longestStreak: 0 };
  }

  const todayIdx = dateKeyToDayIndex(toUtcDateKey(new Date()));
  const daySet = new Set(studyActivityDates.map(dateKeyToDayIndex));
  const sortedDays = Array.from(daySet).sort((a, b) => a - b);

  let longestStreak = 0;
  let running = 0;
  let prev = null;

  for (const dayIdx of sortedDays) {
    running = prev !== null && dayIdx === prev + 1 ? running + 1 : 1;
    if (running > longestStreak) longestStreak = running;
    prev = dayIdx;
  }

  let currentStreak = 0;
  if (daySet.has(todayIdx) || daySet.has(todayIdx - 1)) {
    let cursor = daySet.has(todayIdx) ? todayIdx : todayIdx - 1;
    while (daySet.has(cursor)) {
      currentStreak += 1;
      cursor -= 1;
    }
  }

  return { currentStreak, longestStreak };
}

async function computeDashboardStats({ userId, totalQuestions }) {
  const [
    progressRecords,
    totalBookmarks,
    recentActivity,
    studyActivities,
    learningRows,
  ] = await Promise.all([
    UserProgress.find({ userId }).lean(),
    Bookmark.countDocuments({ userId }),
    UserActivity.find({ userId }).sort({ createdAt: -1 }).limit(10).lean(),
    UserActivity.find({
      userId,
      type: { $in: ["question_attempted", "question_solved", "question_failed"] },
    })
      .select("type resourceId createdAt")
      .lean(),
    LearningProgress.aggregate([
      { $match: { userId } },
      {
        $group: {
          _id: { section: "$section", group: "$group" },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  let totalSolved = 0;
  let totalAttempted = 0;
  let inProgressCount = 0;
  const topicMap = new Map();
  const difficultyMap = new Map();
  const dailySolvedMap = new Map();

  for (const record of progressRecords) {
    if (record.attempts > 0 || record.status !== "not_started") {
      totalAttempted += 1;
    }

    const topicKey = record.topic || "General";
    const topicEntry = topicMap.get(topicKey) || { topic: topicKey, solved: 0, attempted: 0 };
    topicEntry.attempted += 1;

    const diffKey = record.difficulty || "Unknown";
    const diffEntry = difficultyMap.get(diffKey) || {
      difficulty: diffKey,
      solved: 0,
      attempted: 0,
    };
    diffEntry.attempted += 1;

    if (record.status === "solved") {
      totalSolved += 1;
      topicEntry.solved += 1;
      diffEntry.solved += 1;

      if (record.solvedAt) {
        const key = toUtcDateKey(new Date(record.solvedAt));
        dailySolvedMap.set(key, (dailySolvedMap.get(key) || 0) + 1);
      }
    } else if (record.status === "attempted") {
      inProgressCount += 1;
    }

    topicMap.set(topicKey, topicEntry);
    difficultyMap.set(diffKey, diffEntry);
  }

  // Last 7 days solved counts
  const dailySolved = [];
  const today = new Date();
  for (let i = 6; i >= 0; i--) {
    const dayDate = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i)
    );
    const key = toUtcDateKey(dayDate);
    dailySolved.push({
      date: key,
      solved: dailySolvedMap.get(key) || 0,
    });
  }

  const activeDateKeys = studyActivities.map((item) => toUtcDateKey(new Date(item.createdAt)));
  const { currentStreak, longestStreak } = calculateStreaks(activeDateKeys);

  const hasTotal = Number.isInteger(totalQuestions) && totalQuestions >= 0;

  return {
    totalSolved,
    totalAttempted,
    inProgressCount,
    remainingQuestions: hasTotal ? Math.max(0, totalQuestions - totalSolved) : null,
    totalBookmarks,
    currentStreak,
    longestStreak,
    topicProgress: Array.from(topicMap.values()).sort((a, b) => b.solved - a.solved),
    difficultyProgress: Array.from(difficultyMap.values()),
    dailySolved,
    recentActivity,
    learningSummary: buildLearningSummary(learningRows),
  };
}

module.exports = {
  runAtomic,
  sessionOpt,
  recordAttempt,
  recordSolve,
  recordReset,
  computeDashboardStats,
};

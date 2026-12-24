const Bookmark = require("../models/Bookmark");
const UserActivity = require("../models/UserActivity");
const { runAtomic, sessionOpt } = require("../services/progressService");

function normalizeQuestionId(raw) {
  const value = String(raw ?? "").trim();
  return value.length > 0 && value.length <= 100 ? value : null;
}

async function getBookmarks(req, res, next) {
  try {
    const bookmarks = await Bookmark.find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: bookmarks.length,
      bookmarks,
    });
  } catch (err) {
    next(err);
  }
}

async function addBookmark(req, res, next) {
  try {
    const questionId = normalizeQuestionId(req.body.questionId);
    if (!questionId) {
      return res.status(400).json({
        success: false,
        message: "questionId is required",
      });
    }

    const bookmark = await runAtomic(async (session) => {
      const opts = sessionOpt(session);

      const existing = await Bookmark.findOne({ userId: req.user.id, questionId }, null, opts);
      if (existing) {
        const conflict = new Error("Question is already bookmarked");
        conflict.statusCode = 409;
        throw conflict;
      }

      const [created] = await Bookmark.create(
        [{ userId: req.user.id, questionId }],
        opts
      );

      await UserActivity.create(
        [
          {
            userId: req.user.id,
            type: "bookmark_added",
            resourceId: questionId,
          },
        ],
        opts
      );

      return created;
    });

    return res.status(201).json({
      success: true,
      message: "Bookmark added",
      bookmark,
    });
  } catch (err) {
    next(err);
  }
}

async function removeBookmark(req, res, next) {
  try {
    const questionId = normalizeQuestionId(req.params.questionId);
    if (!questionId) {
      return res.status(400).json({
        success: false,
        message: "Valid questionId is required",
      });
    }

    const deleted = await runAtomic(async (session) => {
      const opts = sessionOpt(session);

      const removed = await Bookmark.findOneAndDelete(
        { userId: req.user.id, questionId },
        opts
      );

      if (!removed) {
        return null;
      }

      await UserActivity.create(
        [
          {
            userId: req.user.id,
            type: "bookmark_removed",
            resourceId: questionId,
          },
        ],
        opts
      );

      return removed;
    });

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: "Bookmark not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Bookmark removed",
      questionId,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getBookmarks,
  addBookmark,
  removeBookmark,
};

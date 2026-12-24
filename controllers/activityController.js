const UserActivity = require("../models/UserActivity");
const { ACTIVITY_TYPES } = UserActivity;

async function createActivity(req, res, next) {
  try {
    const type = String(req.body.type || "").trim();
    const resourceId = String(req.body.resourceId ?? "").trim();
    const topic = req.body.topic ? String(req.body.topic).trim().slice(0, 120) : null;
    const rawMetadata = req.body.metadata;

    if (!ACTIVITY_TYPES.includes(type)) {
      return res.status(400).json({
        success: false,
        message: `Invalid activity type. Allowed: ${ACTIVITY_TYPES.join(", ")}`,
      });
    }

    if (!resourceId || resourceId.length > 150) {
      return res.status(400).json({
        success: false,
        message: "A valid resourceId is required",
      });
    }

    const metadata =
      rawMetadata && typeof rawMetadata === "object" && !Array.isArray(rawMetadata)
        ? rawMetadata
        : {};

    const activity = await UserActivity.create({
      userId: req.user.id,
      type,
      resourceId,
      topic,
      metadata,
    });

    return res.status(201).json({
      success: true,
      message: "Activity recorded",
      activity,
    });
  } catch (err) {
    next(err);
  }
}

async function getActivities(req, res, next) {
  try {
    const filter = { userId: req.user.id };

    if (req.query.type) {
      const requestedType = String(req.query.type).trim();
      if (!ACTIVITY_TYPES.includes(requestedType)) {
        return res.status(400).json({
          success: false,
          message: `Invalid activity type filter. Allowed: ${ACTIVITY_TYPES.join(", ")}`,
        });
      }
      filter.type = requestedType;
    }

    const rawLimit = Number(req.query.limit ?? 30);
    const limit = Number.isInteger(rawLimit)
      ? Math.min(100, Math.max(1, rawLimit))
      : 30;

    const activities = await UserActivity.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    return res.status(200).json({
      success: true,
      count: activities.length,
      activities,
    });
  } catch (err) {
    next(err);
  }
}

async function getActivitySummary(req, res, next) {
  try {
    const [countsByType, activeDaysResult] = await Promise.all([
      UserActivity.aggregate([
        { $match: { userId: req.user.id } },
        { $group: { _id: "$type", count: { $sum: 1 } } },
      ]),
      UserActivity.aggregate([
        { $match: { userId: req.user.id } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          },
        },
        { $count: "activeDays" },
      ]),
    ]);

    const byType = {};
    let totalActivities = 0;
    for (const row of countsByType) {
      byType[row._id] = row.count;
      totalActivities += row.count;
    }

    return res.status(200).json({
      success: true,
      summary: {
        totalActivities,
        activeDays: activeDaysResult[0]?.activeDays || 0,
        byType,
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createActivity,
  getActivities,
  getActivitySummary,
};

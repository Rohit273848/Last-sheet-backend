const LearningProgress = require("../models/LearningProgress");
const {
  LEARNING_SCHEMA_MAP,
  LEARNING_SECTIONS,
  isValidSectionGroup,
} = LearningProgress;

const MAX_BATCH_ITEMS = 500;

function normalizeItemId(raw) {
  const value = String(raw ?? "").trim();
  return value.length > 0 && value.length <= 160 ? value : null;
}

function createEmptyProgressMap(onlySection) {
  const result = {};
  const sections = onlySection ? [onlySection] : LEARNING_SECTIONS;
  for (const section of sections) {
    result[section] = {};
    for (const group of LEARNING_SCHEMA_MAP[section]) {
      result[section][group] = [];
    }
  }
  return result;
}

function buildLearningSummary(docs) {
  const summary = {};
  for (const section of LEARNING_SECTIONS) {
    summary[section] = { total: 0, groups: {} };
    for (const group of LEARNING_SCHEMA_MAP[section]) {
      summary[section].groups[group] = 0;
    }
  }

  for (const row of docs) {
    const section = row._id?.section;
    const group = row._id?.group;
    const count = row.count || 0;
    if (!summary[section] || summary[section].groups[group] === undefined) {
      continue;
    }
    summary[section].groups[group] = count;
    summary[section].total += count;
  }

  return summary;
}

async function getLearningProgress(req, res, next) {
  try {
    const filter = { userId: req.user.id };
    let requestedSection = null;

    if (req.query.section !== undefined) {
      const section = String(req.query.section).trim();
      if (!LEARNING_SCHEMA_MAP[section]) {
        return res.status(400).json({
          success: false,
          message: `Invalid section. Allowed: ${LEARNING_SECTIONS.join(", ")}`,
        });
      }
      filter.section = section;
      requestedSection = section;
    }

    const records = await LearningProgress.find(filter)
      .select("section group itemId completedAt -_id")
      .lean();

    const progress = createEmptyProgressMap(requestedSection);
    for (const record of records) {
      if (progress[record.section]?.[record.group]) {
        progress[record.section][record.group].push(record.itemId);
      }
    }

    return res.status(200).json({
      success: true,
      count: records.length,
      progress,
    });
  } catch (err) {
    next(err);
  }
}

async function setLearningItem(req, res, next) {
  try {
    const section = String(req.body?.section || "").trim();
    const group = String(req.body?.group || "").trim();
    const itemId = normalizeItemId(req.body?.itemId);
    const done = req.body?.done;

    if (!isValidSectionGroup(section, group)) {
      return res.status(400).json({
        success: false,
        message: "Invalid section or group",
      });
    }

    if (!itemId) {
      return res.status(400).json({
        success: false,
        message: "Valid itemId is required",
      });
    }

    if (typeof done !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "done must be a boolean",
      });
    }

    const key = { userId: req.user.id, section, group, itemId };

    if (done) {
      await LearningProgress.updateOne(
        key,
        { $setOnInsert: { completedAt: new Date() } },
        { upsert: true }
      );
    } else {
      await LearningProgress.deleteOne(key);
    }

    return res.status(200).json({
      success: true,
      section,
      group,
      itemId,
      done,
    });
  } catch (err) {
    next(err);
  }
}

async function setLearningBatch(req, res, next) {
  try {
    const rawItems = req.body?.items;
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      return res.status(400).json({
        success: false,
        message: "items must be a non-empty array",
      });
    }

    if (rawItems.length > MAX_BATCH_ITEMS) {
      return res.status(400).json({
        success: false,
        message: `Batch cannot exceed ${MAX_BATCH_ITEMS} items`,
      });
    }

    const now = new Date();
    const operations = [];

    for (const raw of rawItems) {
      const section = String(raw?.section || "").trim();
      const group = String(raw?.group || "").trim();
      const itemId = normalizeItemId(raw?.itemId);
      const done = raw?.done;

      if (!isValidSectionGroup(section, group) || !itemId || typeof done !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "Each item must include valid section, group, itemId, and boolean done",
        });
      }

      const filter = { userId: req.user.id, section, group, itemId };
      if (done) {
        operations.push({
          updateOne: {
            filter,
            update: { $setOnInsert: { completedAt: now } },
            upsert: true,
          },
        });
      } else {
        operations.push({
          deleteOne: { filter },
        });
      }
    }

    await LearningProgress.bulkWrite(operations, { ordered: false });

    return res.status(200).json({
      success: true,
      updated: operations.length,
    });
  } catch (err) {
    next(err);
  }
}

async function getLearningSummary(req, res, next) {
  try {
    const rows = await LearningProgress.aggregate([
      { $match: { userId: req.user.id } },
      {
        $group: {
          _id: { section: "$section", group: "$group" },
          count: { $sum: 1 },
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      summary: buildLearningSummary(rows),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getLearningProgress,
  setLearningItem,
  setLearningBatch,
  getLearningSummary,
  buildLearningSummary,
};

const mongoose = require("mongoose");

const LEARNING_SCHEMA_MAP = Object.freeze({
  aptitude: ["quantitative", "verbal", "reasoning"],
  sql: ["modules"],
  interviews: ["done", "revision"],
  tcs_nqt: [
    "questions",
    "process",
    "tech_checklist",
    "iq",
    "project_prep",
    "mr",
    "hr",
    "forgotten",
    "interview_day",
    "roadmap",
    "readiness",
  ],
});

const LEARNING_SECTIONS = Object.freeze(Object.keys(LEARNING_SCHEMA_MAP));
const ALL_LEARNING_GROUPS = Object.freeze(
  Object.values(LEARNING_SCHEMA_MAP).flat()
);

function isValidSectionGroup(section, group) {
  const allowedGroups = LEARNING_SCHEMA_MAP[section];
  return Array.isArray(allowedGroups) && allowedGroups.includes(group);
}

const learningProgressSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    section: {
      type: String,
      required: [true, "section is required"],
      enum: {
        values: LEARNING_SECTIONS,
        message: "Unsupported learning section",
      },
    },
    group: {
      type: String,
      required: [true, "group is required"],
      enum: {
        values: ALL_LEARNING_GROUPS,
        message: "Unsupported learning group",
      },
    },
    itemId: {
      type: String,
      required: [true, "itemId is required"],
      trim: true,
      maxlength: [160, "itemId cannot exceed 160 characters"],
    },
    completedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: "learning_progress",
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Guarantee at most one record per account, section, group, and item
learningProgressSchema.index(
  { userId: 1, section: 1, group: 1, itemId: 1 },
  { unique: true }
);

const LearningProgress = mongoose.model(
  "LearningProgress",
  learningProgressSchema
);

module.exports = LearningProgress;
module.exports.LEARNING_SCHEMA_MAP = LEARNING_SCHEMA_MAP;
module.exports.LEARNING_SECTIONS = LEARNING_SECTIONS;
module.exports.isValidSectionGroup = isValidSectionGroup;

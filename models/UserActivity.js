const mongoose = require("mongoose");

const ACTIVITY_TYPES = [
  "question_attempted",
  "question_solved",
  "question_failed",
  "topic_visited",
  "bookmark_added",
  "bookmark_removed",
  "compiler_used",
];

const userActivitySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    type: {
      type: String,
      required: [true, "Activity type is required"],
      enum: {
        values: ACTIVITY_TYPES,
        message: "Unsupported activity type",
      },
    },
    resourceId: {
      type: String,
      required: [true, "resourceId is required"],
      trim: true,
    },
    topic: {
      type: String,
      trim: true,
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: "user_activities",
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

userActivitySchema.index({ userId: 1, createdAt: -1 });

const UserActivity = mongoose.model("UserActivity", userActivitySchema);

module.exports = UserActivity;
module.exports.ACTIVITY_TYPES = ACTIVITY_TYPES;

const mongoose = require("mongoose");

const userProgressSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    questionId: {
      type: String,
      required: [true, "questionId is required"],
      trim: true,
    },
    topic: {
      type: String,
      required: [true, "topic is required"],
      trim: true,
      default: "General",
    },
    difficulty: {
      type: String,
      enum: ["Basic", "Easy", "Medium", "Hard", "Unknown"],
      default: "Unknown",
    },
    status: {
      type: String,
      enum: ["not_started", "attempted", "solved"],
      default: "not_started",
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    firstAttemptedAt: {
      type: Date,
      default: null,
    },
    lastAttemptedAt: {
      type: Date,
      default: null,
    },
    solvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "user_progress",
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Guarantee at most one progress document per student per question
userProgressSchema.index({ userId: 1, questionId: 1 }, { unique: true });

module.exports = mongoose.model("UserProgress", userProgressSchema);

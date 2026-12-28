/**
 * End-to-end API test suite for the DSA Platform Backend.
 *
 * Requires a live MongoDB connection configured in backend/.env (MONGODB_URI and JWT_SECRET).
 * Run with: npm test
 *
 * Automatically cleans up the temporary test users it creates.
 */
require("dotenv").config();
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const { createApp } = require("../server");
const User = require("../models/User");
const UserProgress = require("../models/UserProgress");
const UserActivity = require("../models/UserActivity");
const Bookmark = require("../models/Bookmark");

async function runTests() {
  if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
    console.error("Set MONGODB_URI and JWT_SECRET in backend/.env before running npm test.");
    process.exit(1);
  }

  await connectDB();
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;
  const runId = Date.now();
  const emailA = `test-student-a-${runId}@example.com`;
  const emailB = `test-student-b-${runId}@example.com`;

  const request = async (path, options = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    const body = await res.json().catch(() => ({}));
    const setCookie = res.headers.get("set-cookie") || "";
    const cookiePair = setCookie.split(";")[0] || "";
    return { status: res.status, body, cookie: cookiePair };
  };

  try {
    // 1. Health check (readiness contract for Render cold-start wake-up)
    const health = await request("/health");
    assert.equal(health.status, 200, "Health endpoint should return 200 when DB is connected");
    assert.equal(health.body.success, true);
    assert.equal(health.body.status, "ready");
    assert.ok(Number.isFinite(Date.parse(health.body.timestamp)), "Health response must include ISO timestamp");

    // 2. Protected route rejects missing cookie
    const unauth = await request("/progress");
    assert.equal(unauth.status, 401, "Missing cookie must return 401");

    // 3. Protected route rejects invalid JWT cookie
    const badJwt = await request("/auth/me", {
      headers: { Cookie: "dsa_token=invalid.jwt.value" },
    });
    assert.equal(badJwt.status, 401, "Invalid JWT must return 401");

    // 4. Register Student A
    const regA = await request("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Student A",
        email: emailA.toUpperCase(),
        password: "password123",
      }),
    });
    assert.equal(regA.status, 201, "Register A should return 201");
    assert.equal(regA.body.user.email, emailA, "Email should be normalized to lowercase");
    assert.equal(regA.body.user.password, undefined, "Password hash must never be returned");
    assert.ok(regA.cookie.startsWith("dsa_token="), "Auth cookie should be set");
    const cookieA = regA.cookie;

    // 5. Duplicate registration returns 409
    const dupA = await request("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Student A Dup",
        email: emailA,
        password: "password123",
      }),
    });
    assert.equal(dupA.status, 409, "Duplicate email must return 409");

    // 6. Invalid password login returns 401
    const badLogin = await request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: emailA, password: "wrongpassword" }),
    });
    assert.equal(badLogin.status, 401, "Wrong password must return 401");

    // 7. Valid login returns 200
    const loginA = await request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: emailA, password: "password123" }),
    });
    assert.equal(loginA.status, 200, "Valid login should return 200");

    // 8. Current user endpoint
    const meA = await request("/auth/me", { headers: { Cookie: cookieA } });
    assert.equal(meA.status, 200);
    assert.equal(meA.body.user.email, emailA);

    // 9. Progress attempt creates record & increments count
    const att1 = await request("/progress/attempt", {
      method: "POST",
      headers: { Cookie: cookieA },
      body: JSON.stringify({ questionId: "101", topic: "1. Arrays", difficulty: "Easy" }),
    });
    assert.equal(att1.status, 200);
    assert.equal(att1.body.progress.status, "attempted");
    assert.equal(att1.body.progress.attempts, 1);

    const att2 = await request("/progress/attempt", {
      method: "POST",
      headers: { Cookie: cookieA },
      body: JSON.stringify({ questionId: "101", topic: "1. Arrays", outcome: "failed" }),
    });
    assert.equal(att2.status, 200);
    assert.equal(att2.body.progress.attempts, 2);

    // 10. Solve question
    const solve = await request("/progress/solve", {
      method: "POST",
      headers: { Cookie: cookieA },
      body: JSON.stringify({ questionId: "101", topic: "1. Arrays", difficulty: "Easy" }),
    });
    assert.equal(solve.status, 200);
    assert.equal(solve.body.progress.status, "solved");
    assert.equal(solve.body.progress.attempts, 3);
    assert.ok(solve.body.progress.solvedAt, "solvedAt should be recorded");

    // 11. Attempt after solve MUST NOT downgrade status
    const attAfterSolve = await request("/progress/attempt", {
      method: "POST",
      headers: { Cookie: cookieA },
      body: JSON.stringify({ questionId: "101", topic: "1. Arrays" }),
    });
    assert.equal(attAfterSolve.status, 200);
    assert.equal(attAfterSolve.body.progress.status, "solved", "Solved status must not be overwritten");
    assert.equal(attAfterSolve.body.progress.attempts, 4);

    // 12. Activity creation & retrieval
    const act = await request("/activity", {
      method: "POST",
      headers: { Cookie: cookieA },
      body: JSON.stringify({ type: "topic_visited", resourceId: "1. Arrays", topic: "1. Arrays" }),
    });
    assert.equal(act.status, 201);

    const actList = await request("/activity?limit=10", { headers: { Cookie: cookieA } });
    assert.equal(actList.status, 200);
    assert.ok(actList.body.count >= 4);

    const actSummary = await request("/activity/summary", { headers: { Cookie: cookieA } });
    assert.equal(actSummary.status, 200);
    assert.ok(actSummary.body.summary.totalActivities >= 4);

    // 13. Bookmarks add, duplicate prevention, list, remove
    const bmAdd = await request("/bookmarks", {
      method: "POST",
      headers: { Cookie: cookieA },
      body: JSON.stringify({ questionId: "101" }),
    });
    assert.equal(bmAdd.status, 201);

    const bmDup = await request("/bookmarks", {
      method: "POST",
      headers: { Cookie: cookieA },
      body: JSON.stringify({ questionId: "101" }),
    });
    assert.equal(bmDup.status, 409, "Duplicate bookmark must return 409");

    // 14. Dashboard statistics
    const dash = await request("/dashboard?totalQuestions=506", {
      headers: { Cookie: cookieA },
    });
    assert.equal(dash.status, 200);
    assert.equal(dash.body.dashboard.totalSolved, 1);
    assert.equal(dash.body.dashboard.remainingQuestions, 505);
    assert.equal(dash.body.dashboard.totalBookmarks, 1);
    assert.ok(dash.body.dashboard.currentStreak >= 1);

    // 15. Cross-user data isolation with Student B
    const regB = await request("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Student B",
        email: emailB,
        password: "password123",
      }),
    });
    assert.equal(regB.status, 201);
    const cookieB = regB.cookie;

    const bProgress = await request("/progress", { headers: { Cookie: cookieB } });
    assert.equal(bProgress.body.count, 0, "Student B must not see Student A progress");

    const bBookmarks = await request("/bookmarks", { headers: { Cookie: cookieB } });
    assert.equal(bBookmarks.body.count, 0, "Student B must not see Student A bookmarks");

    const bDeleteA = await request("/bookmarks/101", {
      method: "DELETE",
      headers: { Cookie: cookieB },
    });
    assert.equal(bDeleteA.status, 404, "Student B must not delete Student A bookmark");

    // 16. Student A removes own bookmark
    const aDelete = await request("/bookmarks/101", {
      method: "DELETE",
      headers: { Cookie: cookieA },
    });
    assert.equal(aDelete.status, 200);

    console.log("All 16 API & data isolation tests passed.");
  } finally {
    const users = await User.find({ email: { $in: [emailA, emailB] } }).select("_id");
    const ids = users.map((u) => u._id);
    if (ids.length) {
      await Promise.all([
        UserProgress.deleteMany({ userId: { $in: ids } }),
        UserActivity.deleteMany({ userId: { $in: ids } }),
        Bookmark.deleteMany({ userId: { $in: ids } }),
        User.deleteMany({ _id: { $in: ids } }),
      ]);
    }
    server.close();
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});

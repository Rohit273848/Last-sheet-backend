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
const googleAuthService = require("../services/googleAuthService");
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
  const emailG = `test-student-g-${runId}@example.com`;
  const googleSubA = `google-sub-a-${runId}`;
  const googleSubG = `google-sub-g-${runId}`;
  const googleSubOther = `google-sub-other-${runId}`;
  const originalVerify = googleAuthService.verifyGoogleAuthPayload;
  const originalGoogleClientId = process.env.GOOGLE_CLIENT_ID;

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

    // --- Google Authentication & Account Linking Tests ---

    // 17. Missing Google credential returns 400
    const gMissing = await request("/auth/google", {
      method: "POST",
      body: JSON.stringify({}),
    });
    assert.equal(gMissing.status, 400, "Missing Google credential must return 400");

    // 18. Real OAuth2Client rejects malformed/invalid ID token
    process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
    const gRealInvalid = await request("/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential: "not.a.valid.google.jwt" }),
    });
    assert.equal(gRealInvalid.status, 401, "Invalid Google JWT must return 401");

    // 19. Stubbed expired Google token returns 401
    googleAuthService.verifyGoogleAuthPayload = async () => {
      const err = new Error("Your Google sign-in token has expired. Please try again.");
      err.statusCode = 401;
      throw err;
    };
    const gExpired = await request("/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential: "expired-token" }),
    });
    assert.equal(gExpired.status, 401, "Expired Google token must return 401");

    // 20. Stubbed unverified Google email returns 403
    googleAuthService.verifyGoogleAuthPayload = async () => {
      const err = new Error("Your Google account email must be verified before signing in.");
      err.statusCode = 403;
      throw err;
    };
    const gUnverified = await request("/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential: "unverified-token" }),
    });
    assert.equal(gUnverified.status, 403, "Unverified Google email must return 403");

    // 21. New Google student registration (ignores spoofed profile fields in req.body)
    googleAuthService.verifyGoogleAuthPayload = async () => ({
      googleId: googleSubG,
      email: emailG,
      name: "Google Student",
      profilePicture: "https://example.com/avatar-g.png",
      emailVerified: true,
    });
    const gRegister = await request("/auth/google", {
      method: "POST",
      body: JSON.stringify({
        code: "mock-auth-code",
        email: "spoofed@example.com",
        name: "Spoofed Name",
      }),
    });
    assert.equal(gRegister.status, 201, "New Google user should return 201");
    assert.equal(gRegister.body.isNewUser, true);
    assert.equal(gRegister.body.user.email, emailG, "Must use verified Google email, not req.body");
    assert.equal(gRegister.body.user.name, "Google Student");
    assert.equal(gRegister.body.user.authProvider, "google");
    assert.equal(gRegister.body.user.profilePicture, "https://example.com/avatar-g.png");
    assert.equal(gRegister.body.user.password, undefined);
    assert.equal(gRegister.body.user.googleId, undefined);
    assert.ok(gRegister.cookie.startsWith("dsa_token="), "Auth cookie should be set for Google user");
    const cookieG = gRegister.cookie;

    // 22. Protected /auth/me works for Google user
    const meG = await request("/auth/me", { headers: { Cookie: cookieG } });
    assert.equal(meG.status, 200);
    assert.equal(meG.body.user.authProvider, "google");

    // 23. Existing Google login returns 200 and does NOT create duplicate
    const gExisting = await request("/auth/google", {
      method: "POST",
      body: JSON.stringify({ code: "mock-auth-code-2" }),
    });
    assert.equal(gExisting.status, 200, "Existing Google user login should return 200");
    assert.equal(gExisting.body.isNewUser, false);
    assert.equal(gExisting.body.user.id, gRegister.body.user.id);
    const gCount = await User.countDocuments({ email: emailG });
    assert.equal(gCount, 1, "Must never create duplicate Google accounts");

    // 24. Google-only user attempting email/password login returns 401
    const gPwdLogin = await request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: emailG, password: "password123" }),
    });
    assert.equal(gPwdLogin.status, 401, "Google-only account cannot login with password");

    // 25. Google-only email attempting password registration returns 409
    const gPwdReg = await request("/auth/register", {
      method: "POST",
      body: JSON.stringify({ name: "Dup", email: emailG, password: "password123" }),
    });
    assert.equal(gPwdReg.status, 409, "Must prevent duplicate email/password account for Google user");

    // 26. Safe account linking: Student A (existing local user with solved question & activity)
    googleAuthService.verifyGoogleAuthPayload = async () => ({
      googleId: googleSubA,
      email: emailA,
      name: "Student A Google",
      profilePicture: "https://example.com/avatar-a.png",
      emailVerified: true,
    });
    const gLinkA = await request("/auth/google", {
      method: "POST",
      body: JSON.stringify({ code: "mock-link-code" }),
    });
    assert.equal(gLinkA.status, 200, "Account linking should return 200");
    assert.equal(gLinkA.body.linked, true);
    assert.equal(gLinkA.body.user.id, regA.body.user.id, "Must reuse existing Student A account");
    assert.equal(gLinkA.body.user.authProvider, "both");
    const aCount = await User.countDocuments({ email: emailA });
    assert.equal(aCount, 1, "Linking must not create duplicate account");

    // 27. Existing progress is preserved after Google login
    const dashAfterLink = await request("/dashboard?totalQuestions=506", {
      headers: { Cookie: gLinkA.cookie },
    });
    assert.equal(dashAfterLink.status, 200);
    assert.equal(dashAfterLink.body.dashboard.totalSolved, 1, "Solved progress must persist after linking");

    // 28. Existing password was NOT overwritten during Google linking
    const loginAAfterLink = await request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: emailA, password: "password123" }),
    });
    assert.equal(loginAAfterLink.status, 200, "Original password must continue working after Google link");

    // 29. Different Google ID with same email is rejected with 409
    googleAuthService.verifyGoogleAuthPayload = async () => ({
      googleId: googleSubOther,
      email: emailA,
      name: "Other Google",
      profilePicture: "",
      emailVerified: true,
    });
    const gConflict = await request("/auth/google", {
      method: "POST",
      body: JSON.stringify({ code: "mock-conflict-code" }),
    });
    assert.equal(gConflict.status, 409, "Conflicting Google ID on same email must return 409");

    console.log("All 29 API, Google Auth, account linking & data isolation tests passed.");
  } finally {
    googleAuthService.verifyGoogleAuthPayload = originalVerify;
    if (originalGoogleClientId === undefined) {
      delete process.env.GOOGLE_CLIENT_ID;
    } else {
      process.env.GOOGLE_CLIENT_ID = originalGoogleClientId;
    }
    const users = await User.find({ email: { $in: [emailA, emailB, emailG] } }).select("_id");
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

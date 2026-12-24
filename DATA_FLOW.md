# Data Flow Guide

Every request in this application follows one simple path:

```text
React Frontend (src/services/*)
        |
        | Axios HTTP Request (withCredentials: true)
        v
Express Route (backend/routes/*)
        |
        v
Auth Middleware (backend/middleware/authMiddleware.js)
        |  verifies HttpOnly JWT cookie -> sets req.user
        v
Controller (backend/controllers/*)
        |  validates request body / params
        v
Service (backend/services/progressService.js)   [only when multi-step/atomic]
        |
        v
Mongoose Model (backend/models/*)
        |
        v
MongoDB Atlas
        |
        v
JSON Response -> React UI State
```

---

## 1. Student Registration

```text
AuthModal -> authService.registerStudent() -> POST /api/auth/register
  -> authController.register()
      1. Validates name, email format, password length (>= 6)
      2. Normalizes email to lowercase & trimmed
      3. Checks User.findOne({ email }) -> 409 if duplicate
      4. Hashes password with bcryptjs (salt rounds = 10)
      5. Saves document in `users` collection
      6. Signs JWT with user._id -> sets HttpOnly cookie `dsa_token`
  -> Returns 201 { success: true, user } (no password hash)
  -> Frontend stores user in React state and loads saved data
```

## 2. Student Login

```text
AuthModal -> authService.loginStudent() -> POST /api/auth/login
  -> authController.login()
      1. Normalizes email & validates non-empty credentials
      2. Queries User.findOne({ email }).select("+password")
      3. Compares password with bcrypt.compare() -> 401 if wrong
      4. Signs JWT -> sets HttpOnly cookie `dsa_token`
  -> Returns 200 { success: true, user }
  -> Frontend fetches /api/progress, /api/bookmarks, /api/activity
```

## 3. Question Attempt

```text
UI (DetailSheet "Revisit") -> progressService.markQuestionAttempted()
  -> POST /api/progress/attempt
  -> authMiddleware.protect() verifies cookie -> req.user.id
  -> progressController.attemptQuestion() validates questionId
  -> progressService.recordAttempt() [MongoDB transaction]:
      1. Finds existing { userId, questionId } in `user_progress`
      2. If new: creates status="attempted", attempts=1, firstAttemptedAt=now
      3. If already "solved": KEEPS status="solved" and solvedAt, increments attempts
      4. Otherwise: sets status="attempted", increments attempts, updates lastAttemptedAt
      5. Inserts `question_attempted` (or `question_failed`) in `user_activities`
  -> Returns 200 { success: true, progress, activity }
```

## 4. Question Completion (Solve)

```text
UI (Checkbox or DetailSheet "Done") -> progressService.markQuestionSolved()
  -> POST /api/progress/solve
  -> authMiddleware.protect() verifies cookie -> req.user.id
  -> progressController.solveQuestion() validates questionId
  -> progressService.recordSolve() [MongoDB transaction]:
      1. Finds existing { userId, questionId } in `user_progress`
      2. Sets status="solved", increments attempts
      3. Sets firstAttemptedAt and solvedAt if not already set
      4. If not previously solved: inserts `question_solved` in `user_activities`
  -> Returns 200 { success: true, progress, activity }
  -> Frontend updates progress map and activity timeline
```

## 5. Bookmark Creation

```text
UI (Bookmark icon) -> bookmarkService.addBookmark()
  -> POST /api/bookmarks { questionId }
  -> authMiddleware.protect() -> req.user.id
  -> bookmarkController.addBookmark() [MongoDB transaction]:
      1. Checks if { userId, questionId } already exists -> 409 if duplicate
      2. Inserts into `bookmarks` collection (unique index enforces safety)
      3. Inserts `bookmark_added` into `user_activities`
  -> Returns 201 { success: true, bookmark }
```

## 6. Bookmark Removal

```text
UI (Bookmark icon) -> bookmarkService.removeBookmark()
  -> DELETE /api/bookmarks/:questionId
  -> authMiddleware.protect() -> req.user.id
  -> bookmarkController.removeBookmark() [MongoDB transaction]:
      1. Runs Bookmark.findOneAndDelete({ userId, questionId })
      2. Returns 404 if bookmark does not exist (or belongs to another user)
      3. Inserts `bookmark_removed` into `user_activities`
  -> Returns 200 { success: true, questionId }
```

## 7. Dashboard Retrieval

```text
UI / Dashboard -> dashboardService.fetchDashboard(506)
  -> GET /api/dashboard?totalQuestions=506
  -> authMiddleware.protect() -> req.user.id
  -> progressController.getDashboard() validates totalQuestions (optional)
  -> progressService.computeDashboardStats():
      Runs 4 parallel MongoDB queries scoped to req.user.id:
        - UserProgress.find({ userId })
        - Bookmark.countDocuments({ userId })
        - UserActivity.find({ userId }).sort({ createdAt: -1 }).limit(10)
        - UserActivity.find({ userId, type: { $in: studyTypes } })
      Computes totalSolved, totalAttempted, remainingQuestions,
      topicProgress, difficultyProgress, dailySolved (last 7 days),
      currentStreak, and longestStreak.
  -> Returns 200 { success: true, dashboard }
```

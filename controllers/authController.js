const bcrypt = require("bcryptjs");
const User = require("../models/User");
const googleAuthService = require("../services/googleAuthService");
const {
  generateToken,
  setAuthCookie,
  clearAuthCookie,
} = require("../utils/generateToken");

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function sanitizeUser(user) {
  return {
    id: user._id || user.id,
    name: user.name,
    email: user.email,
    profilePicture: user.profilePicture || "",
    authProvider: user.authProvider || "local",
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function register(req, res, next) {
  try {
    const name = String(req.body.name || "").trim();
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || "");

    if (!name || name.length < 2) {
      return res.status(400).json({
        success: false,
        field: "name",
        message: "Please enter your name (at least 2 characters).",
      });
    }

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        success: false,
        field: "email",
        message: "Please enter a valid email address.",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        field: "password",
        message: "Password must be at least 6 characters long.",
      });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        field: "email",
        message:
          existingUser.authProvider === "google"
            ? "An account with this email already exists via Google Sign-In. Please click 'Continue with Google' to sign in."
            : "An account with this email already exists. Try signing in instead.",
      });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const user = await User.create({
      name,
      email,
      password: passwordHash,
      authProvider: "local",
    });

    const token = generateToken(user._id);
    setAuthCookie(res, token);

    return res.status(201).json({
      success: true,
      message: "Account created successfully",
      user: sanitizeUser(user),
    });
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || "");

    if (!email) {
      return res.status(400).json({
        success: false,
        field: "email",
        message: "Please enter your email address.",
      });
    }

    if (!password) {
      return res.status(400).json({
        success: false,
        field: "password",
        message: "Please enter your password.",
      });
    }

    const user = await User.findOne({ email }).select("+password");
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Incorrect email or password. Please double-check and try again.",
      });
    }

    if (!user.password) {
      return res.status(401).json({
        success: false,
        message:
          "This account uses Google Sign-In. Please click 'Continue with Google' to sign in.",
      });
    }

    const isPasswordMatch = await bcrypt.compare(password, user.password);
    if (!isPasswordMatch) {
      return res.status(401).json({
        success: false,
        field: "password",
        message: "Incorrect email or password. Please double-check and try again.",
      });
    }

    const token = generateToken(user._id);
    setAuthCookie(res, token);

    return res.status(200).json({
      success: true,
      message: "Signed in successfully",
      user: sanitizeUser(user),
    });
  } catch (err) {
    next(err);
  }
}

async function googleLogin(req, res, next) {
  try {
    // Only trust the Google authorization code / ID token, never raw profile fields from req.body
    const { code, credential } = req.body || {};
    const profile = await googleAuthService.verifyGoogleAuthPayload({
      code,
      credential,
    });

    // 1. Existing Google-linked account
    let user = await User.findOne({ googleId: profile.googleId });
    if (user) {
      if (!user.profilePicture && profile.profilePicture) {
        user.profilePicture = profile.profilePicture;
        await user.save();
      }

      const token = generateToken(user._id);
      setAuthCookie(res, token);

      return res.status(200).json({
        success: true,
        message: "Signed in with Google",
        isNewUser: false,
        linked: false,
        user: sanitizeUser(user),
      });
    }

    // 2. Existing email/password account with the same verified Google email -> safe account link
    user = await User.findOne({ email: profile.email }).select("+password");
    if (user) {
      if (user.googleId && user.googleId !== profile.googleId) {
        return res.status(409).json({
          success: false,
          field: "email",
          message: "This email is already linked to a different Google account.",
        });
      }

      user.googleId = profile.googleId;
      user.authProvider = user.password ? "both" : "google";
      if (!user.profilePicture && profile.profilePicture) {
        user.profilePicture = profile.profilePicture;
      }
      // Never overwrite an existing account's password during Google sign-in
      await user.save();

      const token = generateToken(user._id);
      setAuthCookie(res, token);

      return res.status(200).json({
        success: true,
        message: "Google account linked and signed in successfully",
        isNewUser: false,
        linked: true,
        user: sanitizeUser(user),
      });
    }

    // 3. New student account via Google (no password stored)
    try {
      user = await User.create({
        name: profile.name,
        email: profile.email,
        googleId: profile.googleId,
        profilePicture: profile.profilePicture,
        authProvider: "google",
      });
    } catch (createErr) {
      if (createErr.code !== 11000) throw createErr;

      // Handle concurrent sign-in race cleanly without creating duplicates
      const existing = await User.findOne({
        $or: [{ googleId: profile.googleId }, { email: profile.email }],
      });
      if (!existing || (existing.googleId && existing.googleId !== profile.googleId)) {
        throw createErr;
      }
      const token = generateToken(existing._id);
      setAuthCookie(res, token);

      return res.status(200).json({
        success: true,
        message: "Signed in with Google",
        isNewUser: false,
        linked: false,
        user: sanitizeUser(existing),
      });
    }

    const token = generateToken(user._id);
    setAuthCookie(res, token);

    return res.status(201).json({
      success: true,
      message: "Account created with Google",
      isNewUser: true,
      linked: false,
      user: sanitizeUser(user),
    });
  } catch (err) {
    next(err);
  }
}

function logout(_req, res) {
  clearAuthCookie(res);
  return res.status(200).json({
    success: true,
    message: "Signed out successfully",
  });
}

function getMe(req, res) {
  return res.status(200).json({
    success: true,
    user: sanitizeUser(req.user),
  });
}

module.exports = { register, login, googleLogin, logout, getMe };

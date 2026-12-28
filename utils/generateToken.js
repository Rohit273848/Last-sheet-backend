const jwt = require("jsonwebtoken");

const COOKIE_NAME = "dsa_token";
const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function parseDurationToMs(value, fallbackMs = ONE_WEEK_MS) {
  if (!value) return fallbackMs;
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value * 1000;
  }

  const match = String(value)
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w)?$/i);
  if (!match) return fallbackMs;

  const amount = Number(match[1]);
  const unit = (match[2] || "s").toLowerCase();
  const multipliers = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
    w: 7 * 24 * 60 * 60 * 1000,
  };

  const result = Math.round(amount * (multipliers[unit] || 1000));
  return result > 0 ? result : fallbackMs;
}

function generateToken(userId) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is missing from environment variables");
  }

  return jwt.sign({ userId: String(userId) }, secret, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });
}

function getCookieOptions() {
  const isProduction = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    maxAge: parseDurationToMs(process.env.JWT_EXPIRES_IN, ONE_WEEK_MS),
    path: "/",
  };
}

function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, getCookieOptions());
}

function clearAuthCookie(res) {
  const { maxAge: _maxAge, ...clearOptions } = getCookieOptions();
  res.clearCookie(COOKIE_NAME, clearOptions);
}

module.exports = {
  COOKIE_NAME,
  generateToken,
  getCookieOptions,
  setAuthCookie,
  clearAuthCookie,
};

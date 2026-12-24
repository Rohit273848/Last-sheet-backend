const jwt = require("jsonwebtoken");

const COOKIE_NAME = "dsa_token";
const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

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
    maxAge: ONE_WEEK_MS,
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


const express = require("express");

const router = express.Router();

const {
    registerUser,
    loginUser,
    getProfile
} = require("../controllers/authController");

const protect = require("../middleware/authMiddleware");
const authRateLimit = require("../middleware/authRateLimit");

// Registration
router.post("/register", authRateLimit.register, registerUser);

// Login
router.post("/login", authRateLimit.login, loginUser);

// User Profile
router.get("/profile", protect, getProfile);

module.exports = router;

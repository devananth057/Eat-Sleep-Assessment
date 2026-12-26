const crypto = require("crypto");
const { ipKeyGenerator, rateLimit } = require("express-rate-limit");

const options = {
    windowMs: 15 * 60 * 1000,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message: "Too many requests. Please try again later." }
};

const loginIpLimit = rateLimit({
    ...options,
    limit: 20
});

const loginIdentityLimit = rateLimit({
    ...options,
    limit: 5,
    skipSuccessfulRequests: true,
    keyGenerator: req => {
        const ip = ipKeyGenerator(req.ip || req.socket.remoteAddress || "");
        const identity = String(req.body?.email || "").trim().toLowerCase();
        const identityHash = crypto.createHash("sha256").update(identity).digest("hex");
        return `${ip}:${identityHash}`;
    }
});

const registerIpLimit = rateLimit({
    ...options,
    limit: 5
});

module.exports = {
    login: [loginIpLimit, loginIdentityLimit],
    register: registerIpLimit
};

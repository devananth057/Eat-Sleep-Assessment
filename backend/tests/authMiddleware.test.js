const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const protect = require("../middleware/authMiddleware");
const { request, response } = require("./helpers");

test("JWT middleware accepts a valid bearer token and attaches its claims", () => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "test-only-secret";
    try {
        const token = jwt.sign({ id: "customer-1", role: "user" }, process.env.JWT_SECRET);
        const req = request({ headers: { authorization: `Bearer ${token}` } });
        const res = response();
        let nextCalled = false;

        protect(req, res, () => { nextCalled = true; });

        assert.equal(nextCalled, true);
        assert.deepEqual(req.user, { id: "customer-1", role: "user", iat: req.user.iat });
    } finally {
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
    }
});

test("JWT middleware rejects missing and invalid bearer tokens", () => {
    for (const authorization of [undefined, "Bearer not-a-token"]) {
        const req = request({ headers: authorization ? { authorization } : {} });
        const res = response();
        let nextCalled = false;

        protect(req, res, () => { nextCalled = true; });

        assert.equal(nextCalled, false);
        assert.equal(res.code, 401);
        assert.ok(res.body.message);
    }
});

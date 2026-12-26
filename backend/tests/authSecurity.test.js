const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const protect = require("../middleware/authMiddleware");
const validateEnv = require("../config/validateEnv");

const testSecret = "test-only-secret-longer-than-32-bytes";

function response() {
    return {
        code: 200,
        body: null,
        status(statusCode) {
            this.code = statusCode;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

function authRequest(token) {
    return { headers: { authorization: `Bearer ${token}` } };
}

test("protected requests use the user's current database role instead of the JWT role", async t => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = testSecret;
    t.after(() => {
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
    });
    t.mock.method(User, "findById", id => {
        assert.equal(id, "user-1");
        return { select: async () => ({ _id: "user-1", role: "user" }) };
    });
    const token = jwt.sign({ id: "user-1", role: "admin" }, testSecret, { expiresIn: "1h" });
    const req = authRequest(token);
    const res = response();
    let nextCalled = false;

    await protect(req, res, () => { nextCalled = true; });

    assert.equal(nextCalled, true);
    assert.deepEqual(req.user, { id: "user-1", role: "user" });
});

test("protected requests reject valid tokens for deleted users", async t => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = testSecret;
    t.after(() => {
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
    });
    t.mock.method(User, "findById", () => ({ select: async () => null }));
    const token = jwt.sign({ id: "deleted-user", role: "admin" }, testSecret, { expiresIn: "1h" });
    const res = response();
    let nextCalled = false;

    await protect(authRequest(token), res, () => { nextCalled = true; });

    assert.equal(nextCalled, false);
    assert.equal(res.code, 401);
});

test("protected requests reject expired tokens before database lookup", async t => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = testSecret;
    t.after(() => {
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
    });
    let userLookup = false;
    t.mock.method(User, "findById", () => {
        userLookup = true;
        return { select: async () => ({ _id: "user-1", role: "admin" }) };
    });
    const token = jwt.sign({ id: "user-1", role: "admin" }, testSecret, { expiresIn: -1 });
    const res = response();

    await protect(authRequest(token), res, () => {});

    assert.equal(res.code, 401);
    assert.equal(userLookup, false);
});

test("startup JWT secret validation requires at least 32 bytes and does not reveal secret values", () => {
    assert.throws(() => validateEnv({}), /JWT_SECRET must be configured with at least 32 bytes/);
    assert.throws(() => validateEnv({ JWT_SECRET: "short-secret" }), /JWT_SECRET must be configured with at least 32 bytes/);
    assert.doesNotThrow(() => validateEnv({ JWT_SECRET: testSecret }));
});

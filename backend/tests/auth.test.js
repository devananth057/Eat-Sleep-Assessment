const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { registerUser, loginUser, getProfile } = require("../controllers/authController");
const adminOnly = require("../middleware/adminMiddleware");
const { query, request, response } = require("./helpers");

const user = {
    _id: "customer-1",
    name: "Test Customer",
    email: "test@example.com",
    phone: "5551234",
    role: "user"
};

test("registration rejects missing fields and short passwords", async t => {
    t.mock.method(User, "findOne", async () => null);
    for (const body of [{}, { name: "Test", email: "test@example.com", phone: "5551234", password: "short" }]) {
        const res = response();
        await registerUser(request({ body }), res);
        assert.equal(res.code, 400);
    }
});

test("auth controllers reject malformed JSON objects and incorrectly typed credentials", async () => {
    for (const body of [null, [], { name: 7, email: "test@example.com", phone: "5551234", password: "Password123" }]) {
        const res = response();
        await registerUser(request({ body }), res);
        assert.equal(res.code, 400);
    }
    const login = response();
    await loginUser(request({ body: { email: 123, password: [] } }), login);
    assert.equal(login.code, 400);
});

test("registration normalizes email, hashes the password, and issues a customer token", async t => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "test-only-secret";
    t.after(() => {
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
    });
    t.mock.method(User, "findOne", async () => null);
    let created;
    t.mock.method(User, "create", async value => {
        created = value;
        return { ...user, ...value, _id: user._id };
    });

    const res = response();
    await registerUser(request({ body: {
        name: "Test Customer",
        email: "  TEST@Example.com ",
        phone: "5551234",
        password: "Password123"
    } }), res);

    assert.equal(res.code, 201);
    assert.equal(created.email, "test@example.com");
    assert.equal(created.role, "user");
    assert.notEqual(created.password, "Password123");
    assert.equal(await bcrypt.compare("Password123", created.password), true);
    assert.deepEqual(jwt.verify(res.body.token, process.env.JWT_SECRET).role, "user");
    assert.equal(res.body.user.password, undefined);
});

test("registration rejects an already registered email", async t => {
    t.mock.method(User, "findOne", async () => user);
    const res = response();
    await registerUser(request({ body: {
        name: user.name, email: user.email, phone: user.phone, password: "Password123"
    } }), res);
    assert.equal(res.code, 409);
    assert.match(res.body.message, /already registered/i);
});

test("login rejects missing credentials and invalid passwords", async t => {
    t.mock.method(User, "findOne", async () => ({ ...user, password: "stored-hash" }));
    t.mock.method(bcrypt, "compare", async () => false);
    const missing = response();
    await loginUser(request({ body: { email: user.email } }), missing);
    assert.equal(missing.code, 400);
    const invalid = response();
    await loginUser(request({ body: { email: user.email, password: "wrong" } }), invalid);
    assert.equal(invalid.code, 401);
});

test("login normalizes email and returns an authenticated user without the password", async t => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "test-only-secret";
    t.after(() => {
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
    });
    t.mock.method(User, "findOne", async filter => {
        assert.equal(filter.email, user.email);
        return { ...user, password: "stored-hash" };
    });
    t.mock.method(bcrypt, "compare", async () => true);

    const res = response();
    await loginUser(request({ body: { email: " TEST@example.com ", password: "Password123" } }), res);

    assert.equal(res.code, 200);
    assert.equal(jwt.verify(res.body.token, process.env.JWT_SECRET).id, user._id);
    assert.equal(res.body.user.password, undefined);
});

test("profile returns the authenticated user without the password", async t => {
    t.mock.method(User, "findById", () => query(user));
    const res = response();
    await getProfile(request({ user: { id: user._id } }), res);
    assert.equal(res.code, 200);
    assert.equal(res.body, user);
});

test("admin authorization allows admins and rejects customers", () => {
    for (const [role, expectedStatus, expectedNext] of [["admin", 200, true], ["user", 403, false]]) {
        const req = request({ user: { role } });
        const res = response();
        let nextCalled = false;
        adminOnly(req, res, () => { nextCalled = true; });
        assert.equal(nextCalled, expectedNext);
        if (!expectedNext) {
            assert.equal(res.code, expectedStatus);
            assert.equal(res.body.message, "Admin access only");
        }
    }
});

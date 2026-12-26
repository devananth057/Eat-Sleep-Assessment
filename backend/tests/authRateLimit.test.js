const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const User = require("../models/User");
const authRoutes = require("../routes/authRoutes");

async function startAuthServer(t) {
    const app = express();
    app.use(express.json());
    app.use("/api/auth", authRoutes);
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });
    t.after(() => new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
    }));
    return `http://127.0.0.1:${server.address().port}/api/auth`;
}

test("registration endpoint throttles repeated requests from one IP", async t => {
    const baseUrl = await startAuthServer(t);
    const statuses = [];
    for (let index = 0; index < 6; index++) {
        const result = await fetch(`${baseUrl}/register`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({})
        });
        statuses.push(result.status);
        if (result.status === 429) {
            const body = await result.json();
            assert.match(body.message, /too many requests/i);
            assert.ok(result.headers.get("ratelimit"));
        }
    }
    assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
});

test("login endpoint throttles repeated failures by IP and normalized identity", async t => {
    const baseUrl = await startAuthServer(t);
    t.mock.method(User, "findOne", async () => null);
    const statuses = [];
    for (let index = 0; index < 6; index++) {
        const result = await fetch(`${baseUrl}/login`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email: "  TEST@example.com ", password: "incorrect" })
        });
        statuses.push(result.status);
    }
    assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429]);
});

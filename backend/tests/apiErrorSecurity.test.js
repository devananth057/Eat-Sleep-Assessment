const test = require("node:test");
const assert = require("node:assert/strict");
const User = require("../models/User");
const Cart = require("../models/Cart");
const { registerUser } = require("../controllers/authController");
const { getCart } = require("../controllers/cartController");
const { createPaymentOrder } = require("../controllers/paymentController");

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

test("authentication database failures do not expose internal exception text", async t => {
    t.mock.method(console, "error", () => {});
    t.mock.method(User, "findOne", async () => {
        throw new Error("mongodb://private-user:private-password@internal-host");
    });
    const res = response();

    await registerUser({
        body: {
            name: "Test",
            email: "test@example.test",
            phone: "5551234",
            password: "Password123"
        }
    }, res);

    assert.equal(res.code, 500);
    assert.deepEqual(res.body, { message: "Unable to register user" });
    assert.doesNotMatch(JSON.stringify(res.body), /private-password|internal-host/);
});

test("cart database failures return a stable client-safe message", async t => {
    t.mock.method(console, "error", () => {});
    t.mock.method(Cart, "findOne", async () => {
        throw new Error("MongoServerSelectionError: secret connection details");
    });
    const res = response();

    await getCart({ user: { id: "customer-1" } }, res);

    assert.equal(res.code, 500);
    assert.deepEqual(res.body, { message: "Unable to load cart" });
    assert.doesNotMatch(JSON.stringify(res.body), /secret connection details/);
});

test("payment provider failures do not expose upstream exception text", async t => {
    t.mock.method(console, "error", () => {});
    t.mock.method(Cart, "findOne", async () => {
        throw new Error("upstream provider credential leaked");
    });
    const res = response();

    await createPaymentOrder({ user: { id: "customer-1" } }, res);

    assert.equal(res.code, 400);
    assert.deepEqual(res.body, { message: "Unable to initiate payment" });
    assert.doesNotMatch(JSON.stringify(res.body), /credential leaked/);
});

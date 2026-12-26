const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");

const gatewayPath = require.resolve("../utils/razorpay");
let gateway;
require.cache[gatewayPath] = {
    id: gatewayPath,
    filename: gatewayPath,
    loaded: true,
    exports: () => gateway
};

const Cart = require("../models/Cart");
const Food = require("../models/Food");
const Restaurant = require("../models/Restaurant");
const PaymentAttempt = require("../models/PaymentAttempt");
const Order = require("../models/Order");
const { verifyPayment } = require("../controllers/paymentController");

const userId = new mongoose.Types.ObjectId();
const restaurantId = new mongoose.Types.ObjectId();
const foodId = new mongoose.Types.ObjectId();
const orderId = new mongoose.Types.ObjectId();
const razorpayOrderId = "order_concurrent_test";
const paymentId = "pay_concurrent_test";
const secret = "test-only-payment-security-secret";

function request() {
    return {
        user: { id: userId },
        body: {
            razorpay_order_id: razorpayOrderId,
            razorpay_payment_id: paymentId,
            razorpay_signature: crypto.createHmac("sha256", secret)
                .update(`${razorpayOrderId}|${paymentId}`)
                .digest("hex")
        }
    };
}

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

function setup(t, { initialStatus = "created", existingOrder = null, createOrder } = {}) {
    process.env.RAZORPAY_KEY_SECRET = secret;
    t.after(() => { delete process.env.RAZORPAY_KEY_SECRET; });
    const attempt = {
        _id: new mongoose.Types.ObjectId(),
        user: userId,
        razorpayOrderId,
        amount: 2500,
        currency: "INR",
        status: initialStatus,
        verificationStartedAt: initialStatus === "verifying" ? new Date() : undefined,
        razorpayPaymentId: initialStatus === "verifying" ? paymentId : undefined
    };
    const cart = {
        _id: new mongoose.Types.ObjectId(),
        restaurant: restaurantId,
        items: [{ food: foodId, quantity: 1 }]
    };
    const food = {
        _id: foodId,
        restaurant: restaurantId,
        name: "Test Dish",
        price: 25,
        image: "/dish.webp",
        isAvailable: true
    };
    let order = existingOrder;
    let createCalls = 0;
    let cartDeleted = 0;
    gateway = {
        payments: {
            fetch: async () => ({
                order_id: razorpayOrderId,
                status: "captured",
                amount: 2500,
                currency: "INR"
            })
        }
    };
    t.mock.method(PaymentAttempt, "findOne", async () => ({ ...attempt }));
    t.mock.method(PaymentAttempt, "findOneAndUpdate", async (filter, update) => {
        const canClaimCreated = attempt.status === "created";
        const reclaim = attempt.status === "verifying" &&
            attempt.verificationStartedAt < filter.$or[1].verificationStartedAt.$lt;
        if (!canClaimCreated && !reclaim) return null;
        Object.assign(attempt, update.$set);
        return { ...attempt };
    });
    t.mock.method(PaymentAttempt, "updateOne", async (filter, update) => {
        if (!filter.status || filter.status.$in?.includes(attempt.status) || filter.status === attempt.status) {
            Object.assign(attempt, update.$set);
            for (const key of Object.keys(update.$unset || {})) delete attempt[key];
        }
    });
    t.mock.method(Order, "findOne", async () => order);
    t.mock.method(Order, "findById", async () => order);
    t.mock.method(Order, "create", async value => {
        createCalls++;
        order = createOrder ? await createOrder(value) : { _id: orderId, ...value };
        return order;
    });
    t.mock.method(Cart, "findOne", async () => cart);
    t.mock.method(Cart, "deleteOne", async () => { cartDeleted++; });
    t.mock.method(Restaurant, "findById", async () => ({ _id: restaurantId, isActive: true }));
    t.mock.method(Food, "findById", async () => food);

    return {
        attempt,
        get order() { return order; },
        get createCalls() { return createCalls; },
        get cartDeleted() { return cartDeleted; }
    };
}

test("concurrent valid payment verification creates at most one order", async t => {
    let releaseOrderCreation;
    let orderCreationStarted;
    const started = new Promise(resolve => { orderCreationStarted = resolve; });
    const creationGate = new Promise(resolve => { releaseOrderCreation = resolve; });
    const state = setup(t, {
        createOrder: async value => {
            orderCreationStarted();
            await creationGate;
            return { _id: orderId, ...value };
        }
    });

    const firstResponse = response();
    const firstVerification = verifyPayment(request(), firstResponse);
    await started;

    const secondResponse = response();
    await verifyPayment(request(), secondResponse);
    releaseOrderCreation();
    await firstVerification;

    assert.equal(state.createCalls, 1);
    assert.equal(firstResponse.code, 200);
    assert.equal(secondResponse.code, 409);
    assert.equal(state.attempt.status, "paid");
});

test("a retry recovers an order created before an interrupted attempt update", async t => {
    const existing = {
        _id: orderId,
        user: userId,
        restaurant: restaurantId,
        items: [{ food: foodId, quantity: 1 }],
        payment: { razorpayOrderId, razorpayPaymentId: paymentId }
    };
    const state = setup(t, { initialStatus: "verifying", existingOrder: existing });
    const res = response();

    await verifyPayment(request(), res);

    assert.equal(res.code, 200);
    assert.equal(res.body.order._id, orderId);
    assert.equal(state.createCalls, 0);
    assert.equal(state.attempt.status, "paid");
    assert.equal(state.attempt.order, orderId);
});

test("order schema has a unique payment-order index as a final duplicate guard", () => {
    const index = Order.schema.indexes().find(([keys]) =>
        keys["payment.razorpayOrderId"] === 1
    );
    assert.ok(index);
    assert.equal(index[1].unique, true);
    assert.deepEqual(index[1].partialFilterExpression, {
        "payment.razorpayOrderId": { $type: "string" }
    });
});

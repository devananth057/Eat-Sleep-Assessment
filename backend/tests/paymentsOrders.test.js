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
const paymentController = require("../controllers/paymentController");
const orderController = require("../controllers/orderController");
const { query, request, response } = require("./helpers");

const userId = new mongoose.Types.ObjectId();
const restaurantId = new mongoose.Types.ObjectId();
const foodId = new mongoose.Types.ObjectId();
const orderId = new mongoose.Types.ObjectId();
const razorpayOrderId = "order_test";
const paymentId = "pay_test";
const secret = "test-only-razorpay-secret";
const restaurant = { _id: restaurantId, name: "Test Restaurant", isActive: true };
const food = {
    _id: foodId,
    restaurant: restaurantId,
    name: "Test Dish",
    price: 21.9,
    image: "/dish.webp",
    isAvailable: true
};
const cart = {
    _id: new mongoose.Types.ObjectId(),
    restaurant: restaurantId,
    items: [{ food: foodId, quantity: 2 }]
};

function userRequest(options = {}) {
    return request({ user: { id: userId, role: "user" }, ...options });
}

function setPaymentSecret(t) {
    const previousSecret = process.env.RAZORPAY_KEY_SECRET;
    process.env.RAZORPAY_KEY_SECRET = secret;
    t.after(() => {
        if (previousSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
        else process.env.RAZORPAY_KEY_SECRET = previousSecret;
    });
}

function paymentSignature(order = razorpayOrderId, payment = paymentId) {
    return crypto.createHmac("sha256", secret)
        .update(`${order}|${payment}`)
        .digest("hex");
}

function mockCartSnapshot(t) {
    t.mock.method(Cart, "findOne", async () => cart);
    t.mock.method(Restaurant, "findById", async () => restaurant);
    t.mock.method(Food, "findById", async () => food);
}

test("payment order uses the server-calculated cart amount and records a test payment attempt", async t => {
    mockCartSnapshot(t);
    let gatewayOrder;
    let attempt;
    gateway = { orders: { create: async options => {
        gatewayOrder = options;
        return { id: razorpayOrderId, amount: options.amount, currency: options.currency };
    } } };
    t.mock.method(PaymentAttempt, "create", async value => { attempt = value; });
    const previousKey = process.env.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_KEY_ID = "rzp_test_key";
    t.after(() => {
        if (previousKey === undefined) delete process.env.RAZORPAY_KEY_ID;
        else process.env.RAZORPAY_KEY_ID = previousKey;
    });

    const res = response();
    await paymentController.createPaymentOrder(userRequest(), res);

    assert.equal(res.code, 201);
    assert.equal(gatewayOrder.amount, 4380);
    assert.equal(gatewayOrder.currency, "INR");
    assert.ok(gatewayOrder.receipt.length <= 40);
    assert.equal(attempt.amount, 4380);
    assert.equal(attempt.razorpayOrderId, razorpayOrderId);
    assert.deepEqual(attempt.cartSnapshot, {
        restaurant: restaurantId,
        items: [{ food: foodId, name: "Test Dish", price: 21.9, quantity: 2, image: "/dish.webp" }],
        total: 43.8
    });
    assert.equal(res.body.key, "rzp_test_key");
});

test("payment order rejects an empty cart without contacting the gateway", async t => {
    t.mock.method(Cart, "findOne", async () => ({ ...cart, items: [] }));
    let gatewayCalled = false;
    gateway = { orders: { create: async () => { gatewayCalled = true; } } };
    const res = response();
    await paymentController.createPaymentOrder(userRequest(), res);
    assert.equal(res.code, 400);
    assert.equal(gatewayCalled, false);
});

test("payment verification requires complete provider details and a matching payment attempt", async t => {
    t.mock.method(PaymentAttempt, "findOne", async () => null);
    const missing = response();
    await paymentController.verifyPayment(userRequest({ body: {} }), missing);
    assert.equal(missing.code, 400);
    const malformed = response();
    await paymentController.verifyPayment(userRequest({ body: null }), malformed);
    assert.equal(malformed.code, 400);
    const unknown = response();
    await paymentController.verifyPayment(userRequest({ body: {
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: paymentSignature()
    } }), unknown);
    assert.equal(unknown.code, 404);
});

test("payment verification rejects bad signatures and marks the attempt failed", async t => {
    setPaymentSecret(t);
    const attempt = { _id: new mongoose.Types.ObjectId(), amount: 4380, currency: "INR", status: "created" };
    t.mock.method(PaymentAttempt, "findOne", async () => attempt);
    let failureUpdate;
    t.mock.method(PaymentAttempt, "updateOne", async (filter, update) => {
        failureUpdate = { filter, update };
        if (filter.status === attempt.status) Object.assign(attempt, update.$set);
    });
    const res = response();
    await paymentController.verifyPayment(userRequest({ body: {
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: "bad-signature"
    } }), res);
    assert.equal(res.code, 400);
    assert.equal(attempt.status, "failed");
    assert.deepEqual(failureUpdate.filter, { _id: attempt._id, status: "created" });
});

test("payment verification creates an order only for a matching captured payment", async t => {
    setPaymentSecret(t);
    mockCartSnapshot(t);
    let createdOrder;
    let clearedCart;
    const attempt = {
        _id: new mongoose.Types.ObjectId(),
        amount: 4380, currency: "INR", status: "created", order: undefined,
        cartSnapshot: {
            restaurant: restaurantId,
            items: [{ food: foodId, name: "Test Dish", price: 21.9, quantity: 2, image: "/dish.webp" }],
            total: 43.8
        }
    };
    t.mock.method(PaymentAttempt, "findOne", async filter => {
        assert.equal(filter.user, userId);
        return attempt;
    });
    gateway = { payments: { fetch: async id => ({
        id, order_id: razorpayOrderId, status: "captured", amount: 4380, currency: "INR"
    }) } };
    t.mock.method(Order, "findOne", async () => null);
    t.mock.method(PaymentAttempt, "findOneAndUpdate", async (filter, update) => {
        assert.equal(filter._id, attempt._id);
        assert.deepEqual(filter.$or[0], { status: "created" });
        Object.assign(attempt, update.$set);
        return { ...attempt };
    });
    t.mock.method(PaymentAttempt, "updateOne", async (filter, update) => {
        assert.equal(filter._id, attempt._id);
        Object.assign(attempt, update.$set);
        for (const key of Object.keys(update.$unset || {})) delete attempt[key];
    });
    t.mock.method(Order, "create", async value => {
        createdOrder = { _id: orderId, ...value };
        return createdOrder;
    });
    t.mock.method(Cart, "deleteOne", async filter => { clearedCart = filter; });

    const res = response();
    await paymentController.verifyPayment(userRequest({ body: {
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: paymentSignature()
    } }), res);

    assert.equal(res.code, 200);
    assert.equal(createdOrder.total, 43.8);
    assert.equal(createdOrder.payment.status, "Paid");
    assert.equal(attempt.status, "paid");
    assert.equal(attempt.order, orderId);
    assert.equal(clearedCart._id, cart._id);
    assert.deepEqual(clearedCart.items.$eq, [{ food: foodId, quantity: 2 }]);
});

test("verification creates the paid snapshot and preserves a cart changed after checkout", async t => {
    setPaymentSecret(t);
    const changedFoodId = new mongoose.Types.ObjectId();
    const changedCart = {
        _id: new mongoose.Types.ObjectId(),
        restaurant: restaurantId,
        items: [{ food: changedFoodId, quantity: 2 }]
    };
    const attempt = {
        _id: new mongoose.Types.ObjectId(),
        amount: 4380,
        currency: "INR",
        status: "created",
        cartSnapshot: {
            restaurant: restaurantId,
            items: [{ food: foodId, name: "Paid Dish", price: 21.9, quantity: 2, image: "/paid.webp" }],
            total: 43.8
        }
    };
    t.mock.method(PaymentAttempt, "findOne", async () => attempt);
    t.mock.method(PaymentAttempt, "findOneAndUpdate", async (filter, update) => {
        Object.assign(attempt, update.$set);
        return attempt;
    });
    t.mock.method(PaymentAttempt, "updateOne", async (filter, update) => {
        Object.assign(attempt, update.$set);
    });
    gateway = { payments: { fetch: async () => ({
        order_id: razorpayOrderId, status: "captured", amount: 4380, currency: "INR"
    }) } };
    t.mock.method(Order, "findOne", async () => null);
    let placedOrder;
    t.mock.method(Order, "create", async value => { placedOrder = { _id: orderId, ...value }; return placedOrder; });
    t.mock.method(Cart, "findOne", async () => changedCart);
    let deleted = false;
    t.mock.method(Cart, "deleteOne", async () => { deleted = true; });

    const res = response();
    await paymentController.verifyPayment(userRequest({ body: {
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: paymentSignature()
    } }), res);

    assert.equal(res.code, 200);
    assert.equal(placedOrder.items[0].food, foodId);
    assert.equal(placedOrder.items[0].name, "Paid Dish");
    assert.equal(deleted, false);
});

test("payment verification does not place orders for uncaptured or mismatched payments", async t => {
    setPaymentSecret(t);
    const attempt = { amount: 4380, currency: "INR", status: "created", save: async () => {} };
    t.mock.method(PaymentAttempt, "findOne", async () => attempt);
    gateway = { payments: { fetch: async () => ({
        order_id: razorpayOrderId, status: "authorized", amount: 4380, currency: "INR"
    }) } };
    let created = false;
    t.mock.method(Order, "create", async () => { created = true; });
    const res = response();
    await paymentController.verifyPayment(userRequest({ body: {
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: paymentSignature()
    } }), res);
    assert.equal(res.code, 400);
    assert.equal(created, false);
});

function setupOrder(t, {
    status = "New",
    paid = true,
    refundResponse = { id: "rfnd_test", status: "pending", amount: 4380 },
    refundFetchResponse = { id: "rfnd_test", status: "processed", amount: 4380 },
    ownerId = userId
} = {}) {
    const current = {
        _id: orderId,
        user: ownerId,
        restaurant: restaurantId,
        status,
        total: 43.8,
        payment: {
            method: "Razorpay",
            status: paid ? "Paid" : "Pending",
            razorpayPaymentId: paymentId
        }
    };
    let refundCalls = 0;
    gateway = {
        payments: {
            refund: async id => {
                refundCalls++;
                assert.equal(id, paymentId);
                if (refundResponse instanceof Error) throw refundResponse;
                return refundResponse;
            },
            fetchRefund: async () => typeof refundFetchResponse === "function"
                ? refundFetchResponse(current)
                : refundFetchResponse,
            fetchMultipleRefund: async () => ({ items: [] })
        }
    };
    t.mock.method(Order, "findOne", async filter =>
        String(filter.user) === String(current.user) ? current : null
    );
    t.mock.method(Order, "findById", () => query(current));
    t.mock.method(Order, "findOneAndUpdate", (filter, update) => {
        if (filter.status && typeof filter.status === "object") {
            if (!filter.status.$in.includes(current.status)) return query(null);
        } else if (filter.status !== current.status) {
            return query(null);
        }
        Object.assign(current, update.$set);
        return query(current);
    });
    t.mock.method(Order, "updateOne", async (filter, update) => {
        const statusFilter = filter["refund.status"];
        if (statusFilter && typeof statusFilter === "object" && "$ne" in statusFilter &&
            current.refund?.status === statusFilter.$ne) return;
        if (statusFilter && typeof statusFilter !== "object" &&
            current.refund?.status !== statusFilter) return;
        Object.assign(current, update.$set);
    });
    return { current, get refundCalls() { return refundCalls; } };
}

test("customer cancellation starts one full refund and repeated cancellation never retries it", async t => {
    const state = setupOrder(t);
    const first = response();
    await orderController.cancelMyOrder(userRequest({ params: { id: orderId } }), first);
    assert.equal(first.code, 200);
    assert.equal(first.body.order.status, "Cancelled");
    assert.equal(first.body.order.refund.status, "Pending");
    assert.equal(first.body.order.refund.amount, 43.8);
    assert.equal(state.refundCalls, 1);
    await orderController.cancelMyOrder(userRequest({ params: { id: orderId } }), response());
    assert.equal(state.refundCalls, 1);
});

test("customer cannot cancel another owner's order or an already completed order", async t => {
    const otherUserId = new mongoose.Types.ObjectId();
    const notOwner = setupOrder(t, { ownerId: otherUserId });
    const denied = response();
    await orderController.cancelMyOrder(userRequest({ params: { id: orderId } }), denied);
    assert.equal(denied.code, 404);
    assert.equal(notOwner.refundCalls, 0);
    const completed = setupOrder(t, { status: "Completed" });
    const conflict = response();
    await orderController.cancelMyOrder(userRequest({ params: { id: orderId } }), conflict);
    assert.equal(conflict.code, 409);
    assert.equal(completed.refundCalls, 0);
});

test("unpaid cancellation requires no refund and uncertain provider errors require reconciliation", async t => {
    const unpaid = setupOrder(t, { paid: false });
    const cancelled = response();
    await orderController.cancelMyOrder(userRequest({ params: { id: orderId } }), cancelled);
    assert.equal(cancelled.body.order.refund.status, "NotRequired");
    assert.equal(unpaid.refundCalls, 0);
    const uncertain = setupOrder(t, { refundResponse: new Error("simulated provider failure") });
    const review = response();
    await orderController.cancelMyOrder(userRequest({ params: { id: orderId } }), review);
    assert.equal(review.body.order.refund.status, "NeedsReview");
    assert.equal(uncertain.refundCalls, 1);
});

test("cancellation keeps malformed or mismatched refund responses in review", async t => {
    const state = setupOrder(t, {
        refundResponse: {
            id: "rfnd_test",
            status: "processed",
            amount: 1000,
            payment_id: "pay_for_another_order"
        }
    });
    const res = response();
    await orderController.cancelMyOrder(userRequest({ params: { id: orderId } }), res);
    assert.equal(res.body.order.refund.status, "NeedsReview");
    assert.equal(res.body.order.refund.amount, 43.8);
    assert.equal(res.body.order.refund.id, "rfnd_test");
    assert.equal(state.refundCalls, 1);
});

test("admin order status transitions permit only the next lifecycle state", async t => {
    const state = setupOrder(t);
    const skipped = response();
    await orderController.updateOrderStatus(userRequest({
        params: { id: orderId }, body: { status: "Ready" }
    }), skipped);
    assert.equal(skipped.code, 409);
    const malformed = response();
    await orderController.updateOrderStatus(userRequest({
        params: { id: orderId }, body: null
    }), malformed);
    assert.equal(malformed.code, 400);
    for (const status of ["Preparing", "Ready", "Completed"]) {
        const res = response();
        await orderController.updateOrderStatus(userRequest({
            params: { id: orderId }, body: { status }
        }), res);
        assert.equal(res.code, 200);
        assert.equal(state.current.status, status);
    }
});

test("refund refresh reads the existing provider refund and rejects malformed order IDs", async t => {
    const state = setupOrder(t, { status: "Cancelled" });
    state.current.refund = { status: "Pending", id: "rfnd_test" };
    const res = response();
    await orderController.refreshRefund(userRequest({ params: { id: orderId } }), res);
    assert.equal(res.code, 200);
    assert.equal(res.body.order.refund.status, "Processed");
    assert.equal(state.refundCalls, 0);
    const invalid = response();
    await orderController.refreshRefund(userRequest({ params: { id: "bad" } }), invalid);
    assert.equal(invalid.code, 400);
});

test("refund refresh rejects mismatched provider details without downgrading processed refunds", async t => {
    const mismatch = setupOrder(t, {
        status: "Cancelled",
        refundFetchResponse: {
            id: "rfnd_unrelated",
            status: "processed",
            amount: 4380,
            payment_id: paymentId
        }
    });
    mismatch.current.refund = { status: "Pending", id: "rfnd_test", amount: 43.8 };
    const rejected = response();
    await orderController.refreshRefund(userRequest({ params: { id: orderId } }), rejected);
    assert.equal(rejected.code, 409);
    assert.equal(mismatch.current.refund.status, "NeedsReview");
    assert.equal(mismatch.refundCalls, 0);

    const stale = setupOrder(t, {
        status: "Cancelled",
        refundFetchResponse: current => {
            current.refund.status = "Processed";
            return { id: "rfnd_test", status: "pending", amount: 4380, payment_id: paymentId };
        }
    });
    stale.current.refund = { status: "Pending", id: "rfnd_test", amount: 43.8 };
    const refreshed = response();
    await orderController.refreshRefund(userRequest({ params: { id: orderId } }), refreshed);
    assert.equal(refreshed.code, 200);
    assert.equal(stale.current.refund.status, "Processed");
});


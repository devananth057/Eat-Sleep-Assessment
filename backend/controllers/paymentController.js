const crypto = require("crypto");
const getRazorpay = require("../utils/razorpay");
const Cart = require("../models/Cart");
const Food = require("../models/Food");
const Restaurant = require("../models/Restaurant");
const User = require("../models/User");
const Order = require("../models/Order");
const PaymentAttempt = require("../models/PaymentAttempt");
const sendSafeError = require("../utils/sendSafeError");

const safePaymentErrors = new Set([
    "Your cart is empty",
    "Restaurant is currently unavailable",
    "One or more food items are unavailable. Please update your cart.",
    "Invalid restaurant in cart",
    "Invalid cart total"
]);
const validateObjectBody = require("../utils/validateObjectBody");

const getCartSnapshot = async (userId) => {
    const cart = await Cart.findOne({ user: userId });
    if (!cart || !cart.items.length) throw new Error("Your cart is empty");

    const restaurant = await Restaurant.findById(cart.restaurant);
    if (!restaurant || !restaurant.isActive) throw new Error("Restaurant is currently unavailable");

    const items = [];
    let total = 0;
    for (const cartItem of cart.items) {
        const food = await Food.findById(cartItem.food);
        if (!food || !food.isAvailable) throw new Error("One or more food items are unavailable. Please update your cart.");
        if (!food.restaurant.equals(cart.restaurant)) throw new Error("Invalid restaurant in cart");
        const price = Number(food.price);
        const lineTotal = price * cartItem.quantity;
        total += lineTotal;
        items.push({
            food: food._id,
            name: food.name,
            price,
            quantity: cartItem.quantity,
            image: food.image
        });
    }
    total = Number(total.toFixed(2));
    if (!Number.isFinite(total) || total <= 0) throw new Error("Invalid cart total");
    return { cart, restaurant, items, total };
};

const clearCartIfMatchesOrder = async (userId, order) => {
    const currentCart = await Cart.findOne({
        user: userId,
        restaurant: order.restaurant
    });
    if (!currentCart) return;

    const orderedItems = (order.items || []).map(item =>
        `${String(item.food)}:${item.quantity}`
    ).sort();
    const cartItems = currentCart.items.map(item =>
        `${String(item.food)}:${item.quantity}`
    ).sort();
    if (JSON.stringify(cartItems) !== JSON.stringify(orderedItems)) return;

    await Cart.deleteOne({
        _id: currentCart._id,
        restaurant: currentCart.restaurant,
        items: { $eq: currentCart.items.map(item => ({
            food: item.food,
            quantity: item.quantity
        })) }
    });
};

// Create a Razorpay order using the server-calculated cart amount.
exports.createPaymentOrder = async (req, res) => {
    try {
        const snapshot = await getCartSnapshot(req.user.id);
        const amount = Math.round(snapshot.total * 100);
        const razorpayOrder = await getRazorpay().orders.create({
            amount,
            currency: "INR",
            receipt: `es_${crypto.randomBytes(16).toString("hex")}`,
            notes: { userId: req.user.id.toString() }
        });

        await PaymentAttempt.create({
            user: req.user.id,
            razorpayOrderId: razorpayOrder.id,
            amount,
            currency: "INR",
            cartSnapshot: {
                restaurant: snapshot.cart.restaurant,
                items: snapshot.items,
                total: snapshot.total
            }
        });

        res.status(201).json({
            key: process.env.RAZORPAY_KEY_ID,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            razorpayOrderId: razorpayOrder.id,
            businessName: "Eat & Sleep"
        });
    } catch (error) {
        sendSafeError(res, error, {
            context: "Payment order creation",
            message: safePaymentErrors.has(error?.message)
                ? error.message
                : "Unable to initiate payment",
            status: 400
        });
    }
};

// Verify signature and confirm payment with Razorpay before creating the food order.
exports.verifyPayment = async (req, res) => {
    try {
        if (!validateObjectBody(req, res)) return;
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({ message: "Payment verification details are missing" });
        }

        const attempt = await PaymentAttempt.findOne({
            razorpayOrderId: razorpay_order_id,
            user: req.user.id
        });
        if (!attempt) return res.status(404).json({ message: "Payment session not found" });

        const expectedSignature = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest("hex");

        const signaturesMatch = expectedSignature.length === razorpay_signature.length &&
            crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(razorpay_signature));
        if (!signaturesMatch) {
            await PaymentAttempt.updateOne(
                { _id: attempt._id, status: "created" },
                { $set: { status: "failed" } }
            );
            return res.status(400).json({ message: "Invalid payment signature" });
        }

        if (attempt.razorpayPaymentId && attempt.razorpayPaymentId !== razorpay_payment_id) {
            return res.status(400).json({ message: "Payment does not match this payment session" });
        }

        const payment = await getRazorpay().payments.fetch(razorpay_payment_id);
        if (payment.order_id !== razorpay_order_id || payment.status !== "captured" ||
            Number(payment.amount) !== attempt.amount || payment.currency !== attempt.currency) {
            return res.status(400).json({ message: "Payment is not captured or payment details do not match. Please contact support if money was deducted." });
        }

        const findExistingOrder = () => Order.findOne({
            "payment.razorpayOrderId": razorpay_order_id,
            "payment.razorpayPaymentId": razorpay_payment_id,
            user: req.user.id
        });
        const finalizeAttempt = async order => {
            await PaymentAttempt.updateOne(
                { _id: attempt._id, status: { $in: ["created", "verifying", "paid"] } },
                {
                    $set: { status: "paid", order: order._id, razorpayPaymentId: razorpay_payment_id },
                    $unset: { verificationStartedAt: 1 }
                }
            );
            return order;
        };
        const sendExistingOrder = async order => {
            await finalizeAttempt(order);
            await clearCartIfMatchesOrder(req.user.id, order);
            return res.status(200).json({
                message: "Payment already verified and order placed",
                order
            });
        };

        const existingOrder = await findExistingOrder();
        if (existingOrder) return await sendExistingOrder(existingOrder);

        if (attempt.status === "paid") {
            const paidOrder = attempt.order ? await Order.findById(attempt.order) : null;
            if (paidOrder) return await sendExistingOrder(paidOrder);
            return res.status(409).json({ message: "Payment order is being reconciled. Please contact support." });
        }

        let snapshot = attempt.cartSnapshot;
        if (!snapshot) {
            snapshot = await getCartSnapshot(req.user.id);
            if (Math.round(snapshot.total * 100) !== attempt.amount) {
                return res.status(409).json({ message: "Cart total changed after payment started. Please contact support before retrying." });
            }
        }

        const reclaimBefore = new Date(Date.now() - 2 * 60 * 1000);
        const claimedAttempt = await PaymentAttempt.findOneAndUpdate(
            {
                _id: attempt._id,
                $or: [
                    { status: "created" },
                    { status: "verifying", verificationStartedAt: { $lt: reclaimBefore } }
                ]
            },
            {
                $set: {
                    status: "verifying",
                    verificationStartedAt: new Date(),
                    razorpayPaymentId: razorpay_payment_id
                }
            },
            { new: true }
        );
        if (!claimedAttempt) {
            const orderPlacedByConcurrentRequest = await findExistingOrder();
            if (orderPlacedByConcurrentRequest) return await sendExistingOrder(orderPlacedByConcurrentRequest);
            return res.status(409).json({ message: "Payment verification is already in progress. Please retry shortly." });
        }

        let order;
        try {
            order = await Order.create({
                user: req.user.id,
                restaurant: snapshot.restaurant || snapshot.cart.restaurant,
                items: snapshot.items,
                subtotal: snapshot.total,
                total: snapshot.total,
                status: "New",
                payment: {
                    method: "Razorpay",
                    status: "Paid",
                    razorpayOrderId: razorpay_order_id,
                    razorpayPaymentId: razorpay_payment_id
                }
            });
        } catch (error) {
            if (error.code !== 11000) throw error;
            const concurrentlyCreatedOrder = await findExistingOrder();
            if (!concurrentlyCreatedOrder) throw error;
            return await sendExistingOrder(concurrentlyCreatedOrder);
        }

        await finalizeAttempt(order);
        await clearCartIfMatchesOrder(req.user.id, order);

        res.status(200).json({ message: "Payment verified and order placed successfully", order });
    } catch (error) {
        sendSafeError(res, error, {
            context: "Payment verification",
            message: safePaymentErrors.has(error?.message)
                ? error.message
                : "Unable to verify payment",
            status: 400
        });
    }
};

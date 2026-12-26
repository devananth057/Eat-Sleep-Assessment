const mongoose = require("mongoose");

const cartSnapshotItemSchema = new mongoose.Schema({
    food: { type: mongoose.Schema.Types.ObjectId, ref: "Food", required: true },
    name: { type: String, required: true },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    image: { type: String, required: true }
}, { _id: false });

const cartSnapshotSchema = new mongoose.Schema({
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true },
    items: { type: [cartSnapshotItemSchema], required: true },
    total: { type: Number, required: true, min: 0 }
}, { _id: false });

const paymentAttemptSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    razorpayOrderId: { type: String, required: true, unique: true },
    amount: { type: Number, required: true }, // paise
    currency: { type: String, default: "INR" },
    status: { type: String, enum: ["created", "verifying", "paid", "failed"], default: "created" },
    cartSnapshot: { type: cartSnapshotSchema },
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
    verificationStartedAt: Date,
    razorpayPaymentId: String
}, { timestamps: true });

module.exports = mongoose.model("PaymentAttempt", paymentAttemptSchema);

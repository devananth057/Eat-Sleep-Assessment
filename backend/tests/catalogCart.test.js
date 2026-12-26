const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Restaurant = require("../models/Restaurant");
const Food = require("../models/Food");
const Cart = require("../models/Cart");
const restaurantController = require("../controllers/restaurantController");
const foodController = require("../controllers/foodController");
const cartController = require("../controllers/cartController");
const { query, request, response } = require("./helpers");

const restaurantId = new mongoose.Types.ObjectId();
const otherRestaurantId = new mongoose.Types.ObjectId();
const foodId = new mongoose.Types.ObjectId();
const otherFoodId = new mongoose.Types.ObjectId();
const userId = new mongoose.Types.ObjectId();

const restaurant = {
    _id: restaurantId,
    name: "Test Restaurant",
    description: "Test menu",
    location: "Test City",
    image: "/restaurant.webp",
    isActive: true
};
const food = {
    _id: foodId,
    restaurant: restaurantId,
    name: "Test Dish",
    price: 12.5,
    image: "/dish.webp",
    isAvailable: true
};
const authRequest = options => request({ user: { id: userId, role: "user" }, ...options });

test("customer restaurant listing only queries active restaurants", async t => {
    let filter;
    t.mock.method(Restaurant, "find", value => {
        filter = value;
        return { sort: () => [restaurant] };
    });
    const res = response();
    await restaurantController.getRestaurants(request(), res);
    assert.deepEqual(filter, { isActive: true });
    assert.deepEqual(res.body, [restaurant]);
});

test("restaurant detail hides inactive locations from customers", async t => {
    t.mock.method(Restaurant, "findById", async () => ({ ...restaurant, isActive: false }));
    const res = response();
    await restaurantController.getRestaurantById(request({ params: { id: restaurantId } }), res);
    assert.equal(res.code, 404);
    assert.equal(res.body.message, "Restaurant not found");
});

test("restaurant creation validates required fields and creates an active restaurant", async t => {
    let created;
    t.mock.method(Restaurant, "create", async value => {
        created = value;
        return { ...restaurant, ...value };
    });
    const invalid = response();
    await restaurantController.addRestaurant(request({ body: {} }), invalid);
    assert.equal(invalid.code, 400);
    const valid = response();
    await restaurantController.addRestaurant(request({ body: {
        name: restaurant.name,
        description: restaurant.description,
        location: restaurant.location,
        image: restaurant.image
    } }), valid);
    assert.equal(valid.code, 201);
    assert.equal(created.name, restaurant.name);
    assert.equal(created.isActive, undefined);
});

test("restaurant and food mutations reject malformed JSON bodies", async () => {
    const invalidRestaurant = response();
    await restaurantController.addRestaurant(request({ body: null }), invalidRestaurant);
    assert.equal(invalidRestaurant.code, 400);
    const invalidFood = response();
    await foodController.addFood(request({ body: [] }), invalidFood);
    assert.equal(invalidFood.code, 400);
    const invalidCart = response();
    await cartController.addToCart(authRequest({ body: null }), invalidCart);
    assert.equal(invalidCart.code, 400);
});

test("restaurant deletion also removes its foods", async t => {
    t.mock.method(Restaurant, "findById", async () => ({
        ...restaurant,
        deleteOne: async () => {}
    }));
    let deletedFilter;
    t.mock.method(Food, "deleteMany", async filter => { deletedFilter = filter; });
    const res = response();
    await restaurantController.deleteRestaurant(request({ params: { id: restaurantId } }), res);
    assert.equal(res.code, 200);
    assert.deepEqual(deletedFilter, { restaurant: restaurantId });
});

test("food creation rejects invalid prices and creates valid menu entries", async t => {
    t.mock.method(Restaurant, "findById", async () => restaurant);
    let created;
    t.mock.method(Food, "create", async value => {
        created = value;
        return { _id: foodId, ...value };
    });
    const input = {
        restaurant: restaurantId,
        name: food.name,
        description: "Test description",
        image: food.image,
        category: "Dinner"
    };
    const invalid = response();
    await foodController.addFood(request({ body: { ...input, price: "not a price" } }), invalid);
    assert.equal(invalid.code, 400);
    const emptyPrice = response();
    await foodController.addFood(request({ body: { ...input, price: "" } }), emptyPrice);
    assert.equal(emptyPrice.code, 400);
    const valid = response();
    await foodController.addFood(request({ body: { ...input, price: "12.50" } }), valid);
    assert.equal(valid.code, 201);
    assert.equal(created.price, 12.5);
});

test("food update rejects negative prices and persists valid updates", async t => {
    const mutableFood = { ...food, save: async () => {} };
    t.mock.method(Food, "findById", async () => mutableFood);
    const invalid = response();
    await foodController.updateFood(request({
        params: { id: foodId },
        body: { price: -1 }
    }), invalid);
    assert.equal(invalid.code, 400);
    const valid = response();
    await foodController.updateFood(request({
        params: { id: foodId },
        body: { price: "18.25", isAvailable: false }
    }), valid);
    assert.equal(valid.code, 200);
    assert.equal(mutableFood.price, 18.25);
    assert.equal(mutableFood.isAvailable, false);
});

test("cart addition validates IDs and quantities before looking up food", async t => {
    let lookups = 0;
    t.mock.method(Food, "findById", async () => { lookups++; return food; });
    for (const body of [{ foodId: "bad" }, { foodId, quantity: 0 }, { foodId, quantity: 1.5 }]) {
        const res = response();
        await cartController.addToCart(authRequest({ body }), res);
        assert.equal(res.code, 400);
    }
    assert.equal(lookups, 0);
});

test("cart addition rejects a second restaurant and adds valid items to the current cart", async t => {
    const currentCart = {
        _id: new mongoose.Types.ObjectId(),
        restaurant: { equals: id => String(id) === String(restaurantId) },
        items: [],
        save: async () => {}
    };
    t.mock.method(Food, "findById", async () => food);
    t.mock.method(Restaurant, "findById", async () => restaurant);
    t.mock.method(Cart, "findOne", async () => currentCart);
    t.mock.method(Cart, "findById", () => query({
        _id: currentCart._id,
        restaurant,
        items: [{ food, quantity: 2 }]
    }));
    const mismatch = response();
    currentCart.restaurant.equals = id => String(id) === String(otherRestaurantId);
    await cartController.addToCart(authRequest({ body: { foodId } }), mismatch);
    assert.equal(mismatch.code, 409);
    currentCart.restaurant.equals = id => String(id) === String(restaurantId);
    const added = response();
    await cartController.addToCart(authRequest({ body: { foodId, quantity: 2 } }), added);
    assert.equal(added.code, 200);
    assert.equal(currentCart.items[0].quantity, 2);
    assert.equal(added.body.cart.subtotal, 25);
});

test("cart quantity updates validate input and recalculate totals", async t => {
    const currentCart = {
        _id: new mongoose.Types.ObjectId(),
        items: [{ food: foodId, quantity: 1 }],
        save: async () => {}
    };
    t.mock.method(Cart, "findOne", async () => currentCart);
    t.mock.method(Cart, "findById", () => query({
        _id: currentCart._id,
        restaurant,
        items: [{ food, quantity: 3 }]
    }));
    t.mock.method(Food, "findById", async () => food);
    const invalid = response();
    await cartController.updateCartQuantity(authRequest({
        params: { foodId },
        body: { quantity: 0 }
    }), invalid);
    assert.equal(invalid.code, 400);
    const updated = response();
    await cartController.updateCartQuantity(authRequest({
        params: { foodId },
        body: { quantity: 3 }
    }), updated);
    assert.equal(updated.code, 200);
    assert.equal(updated.body.cart.total, 37.5);
});

test("cart item removal deletes an empty cart and clear always returns an empty cart", async t => {
    const currentCart = {
        _id: new mongoose.Types.ObjectId(),
        items: [{ food: foodId }],
        save: async () => {}
    };
    t.mock.method(Cart, "findOne", async () => currentCart);
    let deleted;
    t.mock.method(Cart, "deleteOne", async filter => { deleted = filter; });
    const removed = response();
    await cartController.removeFromCart(authRequest({ params: { foodId } }), removed);
    assert.equal(removed.code, 200);
    assert.deepEqual(deleted, { _id: currentCart._id });
    const cleared = response();
    await cartController.clearCart(authRequest(), cleared);
    assert.deepEqual(cleared.body.cart, { items: [], subtotal: 0, total: 0 });
});

test("cart rejects malformed quantity-update and removal IDs", async () => {
    const updated = response();
    await cartController.updateCartQuantity(authRequest({
        params: { foodId: "bad" }, body: { quantity: 2 }
    }), updated);
    assert.equal(updated.code, 400);
    const removed = response();
    await cartController.removeFromCart(authRequest({ params: { foodId: "bad" } }), removed);
    assert.equal(removed.code, 400);
});

test("customer food catalog excludes foods from inactive restaurants", async t => {
    let foodFilter;
    t.mock.method(Restaurant, "find", () => ({
        select: async () => [{ _id: restaurantId }]
    }));
    t.mock.method(Food, "find", filter => {
        foodFilter = filter;
        return {
            populate() { return this; },
            sort: async () => [food]
        };
    });
    const res = response();
    await foodController.getAvailableFoods(request(), res);
    assert.deepEqual(foodFilter, { isAvailable: true, restaurant: { $in: [restaurantId] } });
    assert.deepEqual(res.body, [food]);
});

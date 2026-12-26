import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import App from "./App";
import {loginUser,registerUser} from "./services/authService";
import {getRestaurants,getRestaurant,getAllRestaurants} from "./services/restaurantService";
import {getAvailableFoods,getFoodsByRestaurant} from "./services/foodService";
import {getCart,addToCart,updateCartQuantity,removeFromCart} from "./services/cartService";
import {createPaymentOrder,verifyPayment} from "./services/paymentService";
import {getMyOrders,getAllOrders,cancelOrder,refreshRefund,updateOrderStatus} from "./services/orderService";
jest.mock("./services/authService");
jest.mock("./services/restaurantService");
jest.mock("./services/foodService");
jest.mock("./services/cartService");
jest.mock("./services/paymentService");
jest.mock("./services/orderService");

const user={name:"Test Customer",role:"user",id:"customer"};
const restaurant={_id:"r1",name:"Spice Trail Kitchen",description:"Biryani",location:"Peelamedu",image:"/images/biryani.webp",rating:4.5,demo:true};
const food={_id:"f1",restaurant:{_id:"r1",name:restaurant.name},name:"Chicken Dum Biryani",category:"Biryani",image:"/images/biryani.webp",description:"Spiced rice",price:219,isAvailable:true,vegetarian:false};
const order={_id:"012345678901234567890123",restaurant,items:[{name:food.name,quantity:1,price:219,image:food.image}],status:"New",total:219,payment:{status:"Paid",method:"Razorpay"},createdAt:"2026-12-22T09:00:00.000Z",user};
const emptyCart={items:[],total:0,subtotal:0};
const filledCart={restaurant,items:[{food:food._id,name:food.name,quantity:1,price:219,image:food.image,isAvailable:true}],total:219,subtotal:219};
beforeEach(()=>{
    localStorage.clear();window.history.replaceState(null,"","/");jest.clearAllMocks();delete window.Razorpay;
    loginUser.mockResolvedValue({token:"simulated",user});
    registerUser.mockResolvedValue({token:"simulated",user});
    getRestaurants.mockResolvedValue([restaurant]);getRestaurant.mockResolvedValue(restaurant);getAllRestaurants.mockResolvedValue([restaurant]);
    getAvailableFoods.mockResolvedValue([food]);getFoodsByRestaurant.mockResolvedValue([food]);
    getCart.mockResolvedValue(emptyCart);getMyOrders.mockResolvedValue({orders:[order]});getAllOrders.mockResolvedValue({orders:[order]});
    addToCart.mockResolvedValue({cart:filledCart});
    updateCartQuantity.mockResolvedValue({cart:{...filledCart,items:[{...filledCart.items[0],quantity:2}],total:438,subtotal:438}});
    removeFromCart.mockResolvedValue({cart:emptyCart});
    cancelOrder.mockResolvedValue({message:"Order cancelled.",order:{...order,status:"Cancelled",refund:{status:"Pending",amount:219,id:"rfnd_test"}}});
    refreshRefund.mockResolvedValue({order:{...order,status:"Cancelled",refund:{status:"Processed",amount:219,id:"rfnd_test"}}});
    window.confirm=jest.fn(()=>true);
});
function signedIn(path,role="user"){localStorage.setItem("user",JSON.stringify({...user,role}));localStorage.setItem("token","simulated");window.history.replaceState(null,"",path);}
test("login first, then discover and filter restaurants and dishes",async()=>{
    render(<App/>);
    expect(await screen.findByRole("heading",{name:"Welcome back"})).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Email address"),{target:{value:"test@example.test"}});
    fireEvent.change(screen.getByLabelText("Password",{exact:true}),{target:{value:"Password123"}});
    fireEvent.click(screen.getByRole("button",{name:"Sign in →"}));
    expect(await screen.findByRole("heading",{name:"Explore restaurants"})).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Biryani",exact:true}));
    expect(await screen.findByRole("heading",{name:"Biryani restaurants"})).toBeInTheDocument();
    expect(screen.getByRole("heading",{name:restaurant.name})).toBeInTheDocument();
});
test("menu adds a food item and cart shortcut opens the cart",async()=>{
    signedIn("/restaurants/r1");render(<App/>);
    expect(await screen.findByRole("heading",{name:restaurant.name})).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Add to cart +"}));
    expect(await screen.findByText("1 in cart")).toBeInTheDocument();
    expect(addToCart).toHaveBeenCalledWith("f1",1);
    fireEvent.click(screen.getByRole("button",{name:"Add one Chicken Dum Biryani"}));
    expect(await screen.findByText("2 in cart")).toBeInTheDocument();
    fireEvent.click(within(screen.getByText("2 items in cart").closest("aside")).getByRole("link",{name:"View Cart →"}));
    expect(await screen.findByRole("heading",{name:"Your Cart"})).toBeInTheDocument();
    expect(screen.getByText("₹438.00",{selector:".phase4-summary-total strong"})).toBeInTheDocument();
});
test("simulated Razorpay checkout verifies payment before displaying orders",async()=>{
    signedIn("/checkout");getCart.mockResolvedValue(filledCart);createPaymentOrder.mockResolvedValue({key:"test",amount:21900,currency:"INR",razorpayOrderId:"order_test"});
    const response={razorpay_order_id:"order_test",razorpay_payment_id:"pay_test",razorpay_signature:"test"};
    verifyPayment.mockResolvedValue({order});window.Razorpay=class {constructor(options){this.options=options;}on(){}open(){this.options.handler(response);}};
    render(<App/>);fireEvent.click(await screen.findByRole("button",{name:"Pay ₹219.00 & Place Order"}));expect(await screen.findByText("Payment successful. Your order has been placed.")).toBeInTheDocument();
    expect(verifyPayment).toHaveBeenCalledWith(response);delete window.Razorpay;
});
test("checkout refreshes changed totals without opening Razorpay",async()=>{
    signedIn("/checkout");
    getCart.mockResolvedValueOnce(filledCart).mockResolvedValueOnce({...filledCart,total:230,subtotal:230});
    createPaymentOrder.mockResolvedValue({key:"test",amount:23000,currency:"INR",razorpayOrderId:"order_test"});
    let checkoutOpened=false;
    window.Razorpay=class {constructor(){checkoutOpened=true;}};
    render(<App/>);
    fireEvent.click(await screen.findByRole("button",{name:"Pay ₹219.00 & Place Order"}));
    expect(await screen.findByText("Your cart or menu prices changed. Review the updated total before starting payment again.")).toBeInTheDocument();
    expect(checkoutOpened).toBe(false);
    expect(verifyPayment).not.toHaveBeenCalled();
});
test("checkout retries verification for the same successful payment without creating another payment",async()=>{
    signedIn("/checkout");getCart.mockResolvedValue(filledCart);
    createPaymentOrder.mockResolvedValue({key:"test",amount:21900,currency:"INR",razorpayOrderId:"order_test"});
    const response={razorpay_order_id:"order_test",razorpay_payment_id:"pay_test",razorpay_signature:"test"};
    verifyPayment.mockRejectedValueOnce({response:{data:{message:"Verification temporarily unavailable."}}})
        .mockResolvedValueOnce({order});
    window.Razorpay=class {constructor(options){this.options=options;}on(){}open(){this.options.handler(response);}};
    render(<App/>);
    fireEvent.click(await screen.findByRole("button",{name:"Pay ₹219.00 & Place Order"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("Verification temporarily unavailable.");
    fireEvent.click(screen.getByRole("button",{name:"Retry payment verification"}));
    expect(await screen.findByText("Payment successful. Your order has been placed.")).toBeInTheDocument();
    expect(verifyPayment).toHaveBeenCalledTimes(2);
    expect(verifyPayment).toHaveBeenNthCalledWith(1,response);
    expect(verifyPayment).toHaveBeenNthCalledWith(2,response);
    expect(createPaymentOrder).toHaveBeenCalledTimes(1);
});
test("customer can cancel and refresh refund; terminal order loses cancel action",async()=>{
    signedIn("/my-orders");render(<App/>);
    fireEvent.click(await screen.findByRole("button",{name:"Cancel order"}));
    expect(await screen.findByText("Refund has been initiated and is awaiting payment-provider processing.")).toBeInTheDocument();
    expect(cancelOrder).toHaveBeenCalledWith(order._id);
    expect(screen.queryByRole("button",{name:"Cancel order"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Check refund status"}));
    expect(await screen.findByText("Refund processed by the payment provider.")).toBeInTheDocument();
});
test("admin order status options are constrained to valid next step and cancellation",async()=>{
    signedIn("/admin/orders","admin");render(<App/>);
    expect(await screen.findByRole("button",{name:"Mark preparing"})).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Cancel order"})).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Mark ready"})).not.toBeInTheDocument();
});
test("protected customer and admin routes redirect users without the required role",async()=>{
    window.history.replaceState(null,"","/my-orders");const {unmount}=render(<App/>);
    expect(await screen.findByRole("heading",{name:"Welcome back"})).toBeInTheDocument();
    expect(getMyOrders).not.toHaveBeenCalled();
    unmount();
    signedIn("/admin/orders");render(<App/>);
    expect(await screen.findByRole("heading",{name:"Explore restaurants"})).toBeInTheDocument();
    expect(getAllOrders).not.toHaveBeenCalled();
});
test("login and registration display service errors without navigating away",async()=>{
    loginUser.mockRejectedValueOnce({response:{data:{message:"Account is locked."}}});
    const {unmount}=render(<App/>);
    fireEvent.change(screen.getByLabelText("Email address"),{target:{value:"test@example.test"}});
    fireEvent.change(screen.getByLabelText("Password",{exact:true}),{target:{value:"Password123"}});
    fireEvent.click(screen.getByRole("button",{name:"Sign in →"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("Account is locked.");
    unmount();
    window.history.replaceState(null,"","/register");
    registerUser.mockRejectedValueOnce({response:{data:{message:"Email already registered"}}});
    render(<App/>);
    fireEvent.change(screen.getByLabelText("Full name"),{target:{value:"Test Customer"}});
    fireEvent.change(screen.getByLabelText("Email address"),{target:{value:"test@example.test"}});
    fireEvent.change(screen.getByLabelText("Phone number"),{target:{value:"5551234"}});
    fireEvent.change(screen.getByLabelText("Password"),{target:{value:"Password123"}});
    fireEvent.click(screen.getByRole("button",{name:"Create account →"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("Email already registered");
});
test("registration completes and redirects the new customer into restaurant discovery",async()=>{
    window.history.replaceState(null,"","/register");render(<App/>);
    fireEvent.change(screen.getByLabelText("Full name"),{target:{value:"Test Customer"}});
    fireEvent.change(screen.getByLabelText("Email address"),{target:{value:"test@example.test"}});
    fireEvent.change(screen.getByLabelText("Phone number"),{target:{value:"5551234"}});
    fireEvent.change(screen.getByLabelText("Password"),{target:{value:"Password123"}});
    fireEvent.click(screen.getByRole("button",{name:"Create account →"}));
    expect(await screen.findByRole("heading",{name:"Explore restaurants"})).toBeInTheDocument();
    expect(registerUser).toHaveBeenCalledWith({name:"Test Customer",email:"test@example.test",phone:"5551234",password:"Password123"});
});
test("cart exposes its loading state and reports quantity update failures",async()=>{
    let resolveCart;
    getCart.mockImplementationOnce(()=>new Promise(resolve=>{resolveCart=resolve;}));
    signedIn("/cart");render(<App/>);
    expect(await screen.findByText("Loading your cart...")).toBeInTheDocument();
    resolveCart({...filledCart,items:[{...filledCart.items[0],quantity:2}],total:438,subtotal:438});
    expect(await screen.findByRole("heading",{name:"Your Cart"})).toBeInTheDocument();
    updateCartQuantity.mockRejectedValueOnce({response:{data:{message:"Dish is unavailable."}}});
    fireEvent.click(screen.getByRole("button",{name:"−"}));
    expect(await screen.findByText("Dish is unavailable.")).toBeInTheDocument();
});
test("initial cart loading errors are shown instead of presenting an empty cart as a successful load",async()=>{
    signedIn("/cart");
    getCart.mockRejectedValueOnce({response:{data:{message:"Cart service unavailable."}}});
    render(<App/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Cart service unavailable.");
    expect(screen.getByRole("heading",{name:"Your cart is empty"})).toBeInTheDocument();
});
test("checkout reports cart loading failures alongside its empty-cart state",async()=>{
    signedIn("/checkout");
    getCart.mockRejectedValueOnce(new Error("offline"));
    render(<App/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load your cart.");
    expect(screen.getByRole("heading",{name:"Your cart is empty"})).toBeInTheDocument();
});
test("customer can remove the final cart item",async()=>{
    signedIn("/cart");getCart.mockResolvedValue(filledCart);render(<App/>);
    fireEvent.click(await screen.findByRole("button",{name:"Remove"}));
    expect(await screen.findByRole("heading",{name:"Your cart is empty"})).toBeInTheDocument();
    expect(removeFromCart).toHaveBeenCalledWith("f1");
});
test("checkout surfaces mocked Razorpay payment failures and releases its loading state",async()=>{
    signedIn("/checkout");getCart.mockResolvedValue(filledCart);
    createPaymentOrder.mockResolvedValue({key:"test",amount:21900,currency:"INR",razorpayOrderId:"order_test"});
    window.Razorpay=class {on(name,handler){if(name==="payment.failed")this.failed=handler;}open(){this.failed({error:{description:"Card declined"}});}};
    render(<App/>);
    fireEvent.click(await screen.findByRole("button",{name:"Pay ₹219.00 & Place Order"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("Card declined");
    expect(screen.getByRole("button",{name:"Pay ₹219.00 & Place Order"})).toBeEnabled();
});
test("customer order history displays loading errors",async()=>{
    signedIn("/my-orders");getMyOrders.mockRejectedValueOnce({response:{data:{message:"Orders service unavailable."}}});
    render(<App/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Orders service unavailable.");
});
test("admin can advance an order to its next status",async()=>{
    signedIn("/admin/orders","admin");
    updateOrderStatus.mockResolvedValue({order:{...order,status:"Preparing"}});
    render(<App/>);
    fireEvent.click(await screen.findByRole("button",{name:"Mark preparing"}));
    expect(updateOrderStatus).toHaveBeenCalledWith(order._id,"Preparing");
    expect(await screen.findByRole("button",{name:"Mark ready"})).toBeInTheDocument();
});

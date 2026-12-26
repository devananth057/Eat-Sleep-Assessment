# Eat & Sleep — MERN Stack Food Ordering Platform

## Project Description

Eat & Sleep is a full-stack food ordering and management application developed using the MERN stack. It provides customers with a platform to discover restaurants, browse food items, manage their shopping cart, complete online payments, track orders and request cancellations.

The application also provides an administrative dashboard for managing restaurants, food items and order statuses.



## Live Demonstration and Application Access

**Live Application:** https://frontend-37g8.vercel.app

### Customer Access

Evaluators can create a new account using the registration page and explore the following functionalities:

- Restaurant and food browsing
- Shopping cart management
- Razorpay checkout
- Order history and tracking
- Order cancellation

### Administrator Access

A demonstration administrator account can be provided privately to evaluators for testing restaurant management, food management and order status updates.

### Payment Testing

Card payment functionality has been manually verified. Evaluators should use Razorpay test mode and avoid real financial transactions.


## Features and Functionality

### Customer Module
- User registration and authentication.
- Restaurant and food discovery.
- Shopping cart management.
- Online payment through Razorpay.
- Order history and status tracking.
- Order cancellation and refund tracking.
- Payment verification recovery.

### Admin Module
- Role-based administrative access.
- Restaurant management.
- Food item management.
- Order management.
- Order status updates.
- Cancellation and refund monitoring.

### Security and Reliability
- JWT-based authentication.
- Password hashing using bcrypt.
- Role-based authorization.
- Login and registration rate limiting.
- Server-side input validation.
- Duplicate payment order prevention.
- Immutable payment cart snapshots.
- Safe API error handling.

## Technologies Used

| Technology | Purpose |
|---|---|
| MongoDB | Database and persistent storage |
| Express.js | Backend REST API framework |
| React.js | Frontend development |
| Node.js | Backend runtime |
| Mongoose | Database modeling |
| JWT | Authentication and authorization |
| bcrypt | Password hashing |
| Razorpay | Online payment integration |
| Axios | Frontend API communication |
| React Testing Library | Frontend testing |
| Node Test Runner | Backend testing |
| Code0 | AI-assisted development |

## Application Architecture

The application follows a layered client-server architecture.

- **Presentation layer:** React components and pages.
- **Communication layer:** REST APIs using Axios.
- **Authentication layer:** JWT and authorization middleware.
- **Business logic layer:** Express controllers.
- **Data layer:** Mongoose models and MongoDB.
- **Payment layer:** Razorpay Checkout and server-side payment verification.

```mermaid
flowchart TD
    A[Customer / Administrator] --> B[React Frontend]
    B --> C[REST API - Axios]
    C --> D[Express and Node.js]
    D --> E[Authentication Middleware]
    E --> F[Business Logic Controllers]
    F --> G[Mongoose Models]
    G --> H[(MongoDB)]
    F --> I[Razorpay Payment Gateway]
```

## Setup and Installation

### Prerequisites

- Node.js and npm
- MongoDB or MongoDB Atlas account
- Razorpay test credentials
- Git
- Visual Studio Code

### Clone the Repository

```bash
git clone https://github.com/devananth057/Eat-Sleep.git
cd Eat-Sleep
```

### Backend Setup

```bash
cd backend
npm ci
```

Create a private `.env` file inside the backend directory:

```env
PORT=3001
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_secure_random_jwt_secret
ADMIN_NAME=your_admin_name
ADMIN_EMAIL=your_admin_email
ADMIN_PASSWORD=your_secure_admin_password
RAZORPAY_KEY_ID=your_test_key_id
RAZORPAY_KEY_SECRET=your_test_key_secret
FRONTEND_URL=http://localhost:3000
```

Generate a secure JWT secret if it is not already configured:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Never commit real environment variables or credentials to GitHub.

### Run the Backend

```bash
npm start
```

### Frontend Setup

Open another terminal from the project root:

```bash
cd frontend
npm ci
```

Create a frontend `.env` file for local development:

```env
REACT_APP_API_URL=http://localhost:3001/api
```

### Run the Frontend

```bash
npm start
```

Open `http://localhost:3000` in a browser.

## Application Screenshots

### Login Page

![Login](screenshots/login.png)

### Restaurant Listing

![Restaurants](screenshots/restaurants.png)

### Food Menu

![Food Menu](screenshots/menu.png)

### Shopping Cart

![Shopping Cart](screenshots/cart.png)

### Order History

![Orders](screenshots/orders.png)

### Admin Dashboard

![Admin Dashboard](screenshots/admin.png)

## AI Development Experience — Code0

I used the Code0 VS Code extension to understand the existing application, plan development improvements, implement targeted changes, identify defects and verify functionality through automated testing.

### Task 1: Automated Testing and Debugging

I used Code0 to analyze existing test coverage and extend automated testing across customer and administrator workflows.

**Problems identified:**
- Malformed request bodies caused server errors.
- Incorrect authentication input types were not properly handled.
- Blank food prices could be treated as zero.
- Cart API failures could be displayed as an empty cart.

**Improvements implemented:**
- Request and input validation.
- Improved cart and checkout error handling.
- Expanded backend and frontend automated tests.

**Verification:** Code0 reported 34 backend tests and 15 frontend tests passing after this activity.

![Code0 Testing](screenshots/code0-testing.png)

### Task 2: Backend Security and Authorization

I used Code0 to review authentication, authorization, sensitive data handling, API security and payment verification.

**Improvements implemented:**
- Current-user lookup to prevent reliance on stale JWT role claims.
- JWT secret validation at startup.
- Authentication endpoint rate limiting.
- Concurrent payment verification protection.
- Secure API error responses.
- Additional security regression tests.

Task 1 and Task 2 were integrated using Git branches, with controller conflicts resolved while preserving both implementations.

**Combined verification:** 46 backend tests and 15 frontend tests passed.

![Code0 Security](screenshots/code0-security.png)

### Task 3: Payment Reliability and Order Management

Code0 identified a checkout reliability problem where payment verification depended on the live cart rather than the original purchased items.

**Improvements implemented:**
- Immutable cart snapshots stored with new payment attempts.
- Server-side amount mismatch detection.
- Preservation of newly added or modified cart items.
- Same-payment verification retry.
- Improved refund reconciliation.
- Protection against stale refund status updates and duplicate refund initiation.

Regression tests were added to verify the new behavior.

![Code0 Payment](screenshots/code0-payment.png)

## Testing and Verification

The final automated verification reported:

| Testing Category | Passed | Failed |
|---|---:|---:|
| Backend | 49 | 0 |
| Frontend | 17 | 0 |
| Total | 66 | 0 |

The frontend production build also compiled successfully.

### Backend Tests

```bash
cd backend
npm test
```

### Frontend Tests

```bash
cd frontend
npm test -- --watchAll=false --runInBand
```

### Production Build

```bash
npm run build
```

MongoDB and Razorpay interactions were mocked during automated verification. These tests do not represent live database or payment-provider integration testing.

## Known Limitations

- Authentication rate limiting currently uses in-memory storage.
- Legacy payment attempts do not contain immutable cart snapshots.
- Reloading the checkout page may lose the client-side payment verification recovery context.
- Uncertain payments and refunds may require manual reconciliation.
- The unique payment-order index must be available in the deployed database.
- Live MongoDB and Razorpay integration require separate verification using a development database and test credentials.

## Conclusion

Eat & Sleep demonstrates practical MERN stack development through frontend implementation, REST API development, database integration, authentication, payment processing, automated testing and administrative workflows.

Code0 assisted with structured development planning, debugging, security improvements and payment reliability, while Git-based integration preserved the changes from each development activity.
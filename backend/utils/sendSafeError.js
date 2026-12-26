module.exports = (res, error, { context, message, status = 500 }) => {
    console.error(`${context} request failed`);
    return res.status(status).json({ message });
};

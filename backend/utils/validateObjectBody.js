module.exports = (req, res) => {
    if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) {
        return true;
    }

    res.status(400).json({ message: "Request body must be a JSON object" });
    return false;
};

const validateEnv = (env = process.env) => {
    if (!env.JWT_SECRET || Buffer.byteLength(env.JWT_SECRET, "utf8") < 32) {
        throw new Error("JWT_SECRET must be configured with at least 32 bytes");
    }
};

module.exports = validateEnv;

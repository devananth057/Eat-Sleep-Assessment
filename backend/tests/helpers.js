const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));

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

function request({ body = {}, params = {}, user, headers = {} } = {}) {
    return { body, params, user, headers };
}

function query(value) {
    return {
        populate() { return this; },
        select() { return this; },
        sort() { return this; },
        then(resolve, reject) {
            return Promise.resolve(value).then(resolve, reject);
        }
    };
}

module.exports = { clone, query, request, response };

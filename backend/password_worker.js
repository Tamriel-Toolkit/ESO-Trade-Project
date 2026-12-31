const { parentPort } = require("node:worker_threads");
const { hashPassword, verifyPassword } = require("./password_helpers");

parentPort.on("message", ({ kind, password, storedHash }) => {
    parentPort.postMessage(kind === "hash" ? hashPassword(password) : verifyPassword(password, storedHash));
});

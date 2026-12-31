// Where the database is. Test runs may only open one inside their own temporary directory.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function resolveExistingParentRealPath(targetPath) {
    const resolved = path.resolve(targetPath);
    if (fs.existsSync(resolved)) {
        return fs.realpathSync(resolved);
    }
    let current = resolved;
    const suffix = [];
    while (!fs.existsSync(current)) {
        const parent = path.dirname(current);
        if (parent === current) break;
        suffix.unshift(path.basename(current));
        current = parent;
    }
    const realCurrent = fs.existsSync(current) ? fs.realpathSync(current) : current;
    return suffix.length > 0 ? path.join(realCurrent, ...suffix) : realCurrent;
}

function resolveDatabasePath(isTestEnvironment) {
    const candidatePath = process.env.DB_PATH || path.join(__dirname, "exports", "eso_catalog.db");
    if (!isTestEnvironment) {
        return candidatePath;
    }
    const sandboxRoot = process.env.ESO_TEST_SANDBOX_ROOT;
    if (typeof sandboxRoot !== "string" || sandboxRoot.trim().length === 0 || !fs.existsSync(sandboxRoot)) {
        throw new Error("Refusing to open database in test environment without an allocated ESO_TEST_SANDBOX_ROOT.");
    }
    const realSandboxRoot = fs.realpathSync(sandboxRoot);
    const realTmp = fs.realpathSync(os.tmpdir());
    if (path.dirname(realSandboxRoot) !== realTmp || !path.basename(realSandboxRoot).startsWith("eso-tests-")) {
        throw new Error(`Unsafe test sandbox root "${sandboxRoot}": must be an eso-tests-* directory in os.tmpdir().`);
    }
    const trimmed = String(candidatePath || "").trim();
    if (!trimmed || trimmed === ":memory:" || /^file:/i.test(trimmed) || trimmed.includes("\0")) {
        throw new Error(`Unsafe test database path "${candidatePath}": must be a file inside "${realSandboxRoot}".`);
    }
    const realCandidate = resolveExistingParentRealPath(trimmed);
    const relative = path.relative(realSandboxRoot, realCandidate);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new Error(`Unsafe test database path "${candidatePath}": outside allocated test sandbox "${realSandboxRoot}".`);
    }
    return realCandidate;
}

module.exports = { resolveDatabasePath };

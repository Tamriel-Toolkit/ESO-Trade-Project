function sqliteDiagnostic(error) {
    if (!error) return "code=UNKNOWN message=Unknown SQLite error";

    const code = error.code || "UNKNOWN";
    const errno = Number.isInteger(error.errno) ? ` errno=${error.errno}` : "";
    const message = error.message || String(error);
    return `code=${code}${errno} message=${message}`;
}

async function rollbackTransaction(dbRun, context, originalError, logger = console) {
    try {
        await dbRun("ROLLBACK");
        return true;
    } catch (rollbackError) {
        logger.error(
            `[DB TRANSACTION] ${context} rollback failed. `
            + `Original error: ${sqliteDiagnostic(originalError)}. `
            + `Rollback error: ${sqliteDiagnostic(rollbackError)}.`
        );
        return false;
    }
}

module.exports = {
    rollbackTransaction,
    sqliteDiagnostic
};

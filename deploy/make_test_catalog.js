// Writes a made-up catalog that passes the production checks: node deploy/make_test_catalog.js <new file>
const fs = require('node:fs');
const { createSandbox } = require('../backend/test-support/sandbox');
const { prepareProductionCatalog } = require('../backend/test-support/production-catalog');

(async () => {
    const sandbox = createSandbox();
    try {
        await prepareProductionCatalog(sandbox);
        fs.copyFileSync(sandbox.dbPath, process.argv[2], fs.constants.COPYFILE_EXCL);
    } finally {
        await sandbox.dispose();
    }
})();

const path = require('node:path');
function resolveDataPaths(env = process.env) {
 const dataDir = env.APP_DATA_DIR ? path.resolve(env.APP_DATA_DIR) : path.join(__dirname, 'data');
 const dbPath = env.APP_DB_PATH ? path.resolve(env.APP_DB_PATH) : path.join(dataDir, 'app.db');
 return {dataDir, dbPath};
}
module.exports = {resolveDataPaths, ...resolveDataPaths()};

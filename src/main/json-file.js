'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Writes a value as JSON to a temp file, then renames it over the real one, so
// a crash mid-write cannot corrupt it.
function writeJson(file, value) {
  const tmp = `${file}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

module.exports = { writeJson };

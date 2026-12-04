// Moves unblurred originals of sensitive item photos from public/uploads
// to private/originals (not served over HTTP).
//
// Older versions kept the original upload next to its "blur-<name>" copy, so the
// unblurred photo stayed publicly reachable at /uploads/<name>.
//
// Usage (inside the backend container or the backend folder):
//   node scripts/cleanup-sensitive-originals.js          # dry run, lists files
//   node scripts/cleanup-sensitive-originals.js --apply  # moves them
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db from '../config/db_mysql.js';
import { moveToPrivateOriginals } from '../middleware/uploadMiddleware.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.join(__dirname, '../public/uploads');
const apply = process.argv.includes('--apply');

const basename = (value) => String(value).split(/[\\/]/).pop();

try {
    const [rows] = await db.execute('SELECT image_path FROM item WHERE image_path IS NOT NULL');
    const referenced = new Set(rows.map(({ image_path }) => basename(image_path)));

    const originals = [...referenced]
        .filter((name) => name.startsWith('blur-'))
        .map((name) => name.slice('blur-'.length))
        // Never move a file that an item still uses directly.
        .filter((name) => name && !referenced.has(name))
        .filter((name) => fs.existsSync(path.join(uploadDir, name)));

    if (!originals.length) {
        console.log('No unblurred originals found.');
    }
    for (const name of originals) {
        const filePath = path.join(uploadDir, name);
        if (apply) {
            const target = await moveToPrivateOriginals(filePath);
            console.log(`Moved ${filePath} -> ${target}`);
        } else {
            console.log(`Would move ${filePath}`);
        }
    }
    if (originals.length && !apply) {
        console.log(`\n${originals.length} file(s) found. Re-run with --apply to move them.`);
    }
} finally {
    await db.end();
}

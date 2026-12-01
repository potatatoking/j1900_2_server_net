import fs from 'node:fs/promises';
import { validateFriendLinks } from '../friend-links.js';

const file = process.argv[2] || new URL('../friend-links.json', import.meta.url);
try {
  const entries = validateFriendLinks(JSON.parse(await fs.readFile(file, 'utf8')));
  console.log(`友链资料检查通过：${entries.length} 个站点。`);
} catch (error) {
  console.error(`友链资料检查失败：${error.message}`);
  process.exitCode = 1;
}

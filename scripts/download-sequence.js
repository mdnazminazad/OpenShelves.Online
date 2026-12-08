import fs from 'fs';
import path from 'path';

const TOTAL_FRAMES = 60;
const OUTPUT_DIR = path.resolve('public/box-open-sequence');

if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

console.log(`Downloading ${TOTAL_FRAMES} high-end 3D animation frames in parallel into ${OUTPUT_DIR}...`);

async function downloadFrame(index) {
  const frameNum = String(index).padStart(3, '0');
  const url = `https://aardvark-book-club.b-cdn.net/frame_${frameNum}.webp`;
  const filePath = path.join(OUTPUT_DIR, `frame_${frameNum}.webp`);

  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 1000) {
    return;
  }

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buffer = await res.arrayBuffer();
    fs.writeFileSync(filePath, Buffer.from(buffer));
    console.log(`✓ Frame ${frameNum} downloaded.`);
  } catch (err) {
    console.error(`✗ Failed frame ${frameNum}: ${err.message}`);
  }
}

async function main() {
  const promises = [];
  for (let i = 0; i < TOTAL_FRAMES; i++) {
    promises.push(downloadFrame(i));
  }
  await Promise.all(promises);
  console.log('✨ All 3D sequence frames successfully downloaded!');
}

main();

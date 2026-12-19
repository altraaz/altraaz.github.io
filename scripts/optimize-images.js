#!/usr/bin/env node
// ========================================================================
// optimize-images.js — يولّد نسخ WebP بمقاسات أصغر لكل صور المنتجات في images/opt/
// الأصل لا يتغير. يعالج الصور الجديدة فقط، فيبقى سريعاً عند كل نشر من لوحة الإدارة.
// يحتاج حزمة sharp (يثبّتها الـ workflow).
// ========================================================================

'use strict';

const fs = require('fs');
const path = require('path');
const { MANIFEST_PATH, ROOT, localPath, optName } = require('./html-parts.js');

const WIDTHS = [400, 640, 900];
const QUALITY = 50;

async function main() {
  const sharp = require('sharp');
  const products = JSON.parse(fs.readFileSync(path.join(ROOT, 'products.json'), 'utf8'));
  const files = [...new Set(products.flatMap(p => (p.images && p.images.length ? p.images : [p.image])).filter(Boolean).map(localPath).filter(Boolean))].sort();
  const old = fs.existsSync(MANIFEST_PATH) ? JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) : {};
  const out = {};
  let made = 0;
  fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });

  for (const f of files) {
    const src = path.join(ROOT, f);
    if (!fs.existsSync(src)) { console.warn(`⚠️ صورة غير موجودة: ${f}`); continue; }
    if (old[f] && old[f].w.every(([file]) => fs.existsSync(path.join(ROOT, file)))) { out[f] = old[f]; continue; }
    const { data, info } = await sharp(src).rotate().toBuffer({ resolveWithObject: true });
    const w = [];
    for (const width of WIDTHS) {
      if (width > 640 && info.width < 800) continue; // الأصل أصغر من أن يستفيد
      const real = Math.min(width, info.width);
      const file = optName(f, width);
      await sharp(data).resize({ width: real }).webp({ quality: QUALITY, effort: 6 }).toFile(path.join(ROOT, file));
      w.push([file, real]);
    }
    out[f] = { width: info.width, height: info.height, w };
    made++;
  }

  // حذف نسخ الصور التي لم تعد مستعملة
  const keep = new Set(Object.values(out).flatMap(m => m.w.map(([file]) => path.basename(file))));
  for (const f of fs.readdirSync(path.dirname(MANIFEST_PATH)))
    if (f.endsWith('.webp') && !keep.has(f)) fs.unlinkSync(path.join(path.dirname(MANIFEST_PATH), f));

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(out, null, 1) + '\n');
  console.log(`✅ ${Object.keys(out).length} صورة محسّنة (${made} جديدة)`);
}

main().catch(err => { console.error('❌', err); process.exit(1); });

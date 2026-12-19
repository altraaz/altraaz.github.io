// ========================================================================
// html-parts.js — أجزاء HTML مشتركة بين مولّد المنتجات ومولّد المدونة
//   - الخطوط من نطاق الموقع نفسه مع تحميل مسبق (بدل Google Fonts التي كانت تؤخر ظهور الصفحة)
//   - صور بمقاسات مناسبة للشاشة بصيغة WebP (يولّدها optimize-images.js) مع الأصل كاحتياط
// ========================================================================

'use strict';

const fs = require('fs');
const path = require('path');
const { SITE_URL } = require('./site-config.js');

const ROOT = path.join(__dirname, '..');
const MANIFEST_PATH = path.join(ROOT, 'images', 'opt', 'manifest.json');
const FALLBACK_IMAGE = '/images/brand/logo.png';
const RAW_PREFIX = /^https:\/\/raw\.githubusercontent\.com\/altraaz\/altraaz\.github\.io\/main\//;

const manifest = fs.existsSync(MANIFEST_PATH) ? JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) : {};

const FONT_PRELOADS = `  <link rel="preload" href="/fonts/tajawal-arabic-400-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/tajawal-arabic-800-normal.woff2" as="font" type="font/woff2" crossorigin>`;

const LOGOS = `<img src="/images/brand/logo.png" alt="الطراز الأصيل - وجارات وديوانيات في الكويت" class="logo-img logo-img-full" width="419" height="160">
        <img src="/images/brand/logo-mobile.png" alt="الطراز الأصيل" class="logo-img logo-img-mobile" width="144" height="144">`;

// لوحة الإدارة تحفظ رابط الصورة على raw.githubusercontent.com؛ الصورة نفسها منشورة على نطاق الموقع
function siteImage(url) {
  return String(url).replace(RAW_PREFIX, `${SITE_URL}/`);
}

// مسار الصورة داخل المستودع، أو null للصور الخارجية
function localPath(url) {
  const u = siteImage(url);
  if (!u.startsWith(`${SITE_URL}/`)) return null;
  return decodeURIComponent(u.slice(SITE_URL.length + 1).split('?')[0]);
}

function optName(local, width) {
  return `images/opt/${local.replace(/^images\//, '').replace(/\//g, '__').replace(/\.[^.]+$/, '')}-${width}.webp`;
}

// وسم صورة: srcset بصيغة WebP + أبعاد حقيقية تمنع تحرك الصفحة. priority للصورة الرئيسية فقط (عنصر LCP)
function imgTag({ url, alt, cls, sizes, priority = false, lazy = true }) {
  const local = localPath(url);
  const m = local && manifest[local];
  const srcset = m ? ` srcset="${m.w.map(([file, real]) => `/${file} ${real}w`).join(', ')}" sizes="${sizes}"` : '';
  const dims = m ? ` width="${m.width}" height="${m.height}"` : '';
  const load = priority ? ' fetchpriority="high"' : lazy ? ' loading="lazy"' : '';
  return `<img src="${local ? `/${local}` : url}"${srcset} alt="${alt}"${cls ? ` class="${cls}"` : ''}${dims}${load} decoding="async" onerror="this.onerror=null;this.removeAttribute('srcset');this.src='${FALLBACK_IMAGE}'">`;
}

module.exports = { FONT_PRELOADS, LOGOS, FALLBACK_IMAGE, MANIFEST_PATH, ROOT, siteImage, localPath, optName, imgTag };

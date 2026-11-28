// ========================================================================
// blog.js — قراءة مقالات المدونة المجدولة
//
// كل مقال ملف في scripts/blog-posts/ بامتداد .post:
//   - في أوله تعليق HTML يحوي بيانات المقال بصيغة JSON
//   - بعده نص المقال (HTML)
//
// المقال لا يُنشر إلا عندما يحين تاريخ publishDate (بتوقيت الكويت).
// الـ GitHub Action يعمل يومياً فينشر المقال في يومه تلقائياً.
// ========================================================================

'use strict';

const fs = require('fs');
const path = require('path');

const POSTS_DIR = path.join(__dirname, 'blog-posts');

const REQUIRED = ['slug', 'title', 'seoTitle', 'description', 'summary', 'publishDate', 'category', 'ctaText', 'ctaMessage'];

// تاريخ اليوم بتوقيت الكويت بصيغة YYYY-MM-DD
// (BLOG_TODAY=YYYY-MM-DD لتجربة النشر بتاريخ آخر محلياً فقط)
function todayKuwait() {
  if (process.env.BLOG_TODAY) return process.env.BLOG_TODAY;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuwait', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

function loadAllPosts() {
  if (!fs.existsSync(POSTS_DIR)) return [];
  const posts = fs.readdirSync(POSTS_DIR)
    .filter(f => f.endsWith('.post'))
    .map(file => {
      const raw = fs.readFileSync(path.join(POSTS_DIR, file), 'utf8');
      const m = raw.match(/^\s*<!--([\s\S]*?)-->/);
      if (!m) throw new Error(`❌ ${file}: لا توجد بيانات المقال في أول الملف`);
      let meta;
      try { meta = JSON.parse(m[1]); } catch (e) {
        throw new Error(`❌ ${file}: بيانات JSON غير صالحة — ${e.message}`);
      }
      REQUIRED.forEach(k => {
        if (!meta[k]) throw new Error(`❌ ${file}: الحقل ${k} مفقود`);
      });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.publishDate)) {
        throw new Error(`❌ ${file}: publishDate يجب أن يكون بصيغة YYYY-MM-DD`);
      }
      if (!/^[a-z0-9-]+$/.test(meta.slug)) {
        throw new Error(`❌ ${file}: slug يجب أن يكون حروفاً لاتينية صغيرة وأرقاماً وشرطات فقط`);
      }
      return { ...meta, body: raw.slice(m[0].length).trim(), file };
    });

  const slugs = new Set();
  posts.forEach(p => {
    if (slugs.has(p.slug)) throw new Error(`❌ الرابط ${p.slug} مكرر في أكثر من مقال`);
    slugs.add(p.slug);
  });
  return posts.sort((a, b) => b.publishDate.localeCompare(a.publishDate));
}

// المقالات التي حان وقت نشرها (الأحدث أولاً)
function loadPublishedPosts(today = todayKuwait()) {
  return loadAllPosts().filter(p => p.publishDate <= today);
}

module.exports = { loadAllPosts, loadPublishedPosts, todayKuwait, POSTS_DIR };

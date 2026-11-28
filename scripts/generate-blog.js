#!/usr/bin/env node
// ========================================================================
// generate-blog.js
// ينشر مقالات المدونة المجدولة من scripts/blog-posts/ عندما يحين تاريخها:
//   - صفحة ثابتة لكل مقال تحت /blog/
//   - بطاقات المقالات في blog/index.html (بين علامتي BLOG:AUTO:START و BLOG:AUTO:END)
// خريطة الموقع تُحدَّث في generate-products.js (يقرأ نفس المقالات المنشورة).
//
// الاستخدام:  node scripts/generate-blog.js
// (يُشغَّل يومياً عبر GitHub Action، فيُنشر كل مقال في تاريخه)
// ========================================================================

'use strict';

const fs = require('fs');
const path = require('path');
const { loadPublishedPosts, loadAllPosts, todayKuwait } = require('./blog.js');
const { SITE_URL, FOCUS_CATEGORIES, categoryInfo } = require('./site-config.js');

const ROOT = path.join(__dirname, '..');
const BLOG_DIR = path.join(ROOT, 'blog');
const BLOG_INDEX = path.join(BLOG_DIR, 'index.html');
const PRODUCTS_JSON = path.join(ROOT, 'products.json');
const BRAND = 'الطراز الأصيل';

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function arabicDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function postUrl(p) { return `${SITE_URL}/blog/${p.slug}.html`; }

// صورة المقال: أول عمل منفّذ في القسم نفسه (صور حقيقية من أعمال المحل)
function pickImage(products, cat) {
  const order = [cat, ...Object.keys(FOCUS_CATEGORIES).filter(c => c !== cat)];
  for (const c of order) {
    const p = products.find(x => x.category === c && !x.noindex && (x.image || (x.images && x.images[0])));
    if (p) return { url: (p.images && p.images[0]) || p.image, alt: p.name };
  }
  return null;
}

function relatedPosts(post, published) {
  const others = published.filter(p => p.slug !== post.slug);
  const same = others.filter(p => p.category === post.category);
  const rest = others.filter(p => p.category !== post.category);
  return [...same, ...rest].slice(0, 3);
}

function renderPost(post, published, products) {
  const cat = FOCUS_CATEGORIES[post.category];
  const info = categoryInfo(post.category);
  const url = postUrl(post);
  const image = pickImage(products, post.category);
  const related = relatedPosts(post, published);

  const schema = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'المدونة', item: `${SITE_URL}/blog/index.html` },
        { '@type': 'ListItem', position: 3, name: post.title, item: url }
      ]
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: post.title,
      description: post.description,
      inLanguage: 'ar-KW',
      datePublished: `${post.publishDate}T06:00:00+03:00`,
      dateModified: `${post.updatedDate || post.publishDate}T06:00:00+03:00`,
      ...(image ? { image: [image.url] } : {}),
      author: { '@type': 'Organization', name: BRAND, url: `${SITE_URL}/` },
      publisher: {
        '@type': 'Organization',
        name: BRAND,
        logo: { '@type': 'ImageObject', url: `${SITE_URL}/images/brand/logo.png` }
      },
      mainEntityOfPage: url
    }
  ];

  const figure = image ? `
    <figure class="article-figure">
      <a href="${cat ? `/${cat.path}` : '/'}"><img src="${escapeHtml(image.url)}" alt="${escapeHtml(image.alt)}" loading="eager" style="width:100%;height:auto;border-radius:12px;"></a>
      <figcaption style="font-size:0.85rem;opacity:0.75;margin-top:0.4rem;">من أعمالنا المنفذة: ${escapeHtml(image.alt)}</figcaption>
    </figure>` : '';

  const relatedHtml = related.length ? `
    <section class="static-block" style="margin-top:1.5rem;">
      <h2>مقالات ذات صلة</h2>
      <ul>
${related.map(r => `        <li><a href="${r.slug}.html">${escapeHtml(r.title)}</a></li>`).join('\n')}
      </ul>
    </section>` : '';

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="${escapeHtml(post.description)}">
  <link rel="canonical" href="${url}">
  <meta property="og:type" content="article">
  <meta property="og:locale" content="ar_KW">
  <meta property="og:site_name" content="${BRAND}">
  <meta property="og:title" content="${escapeHtml(post.title)} | مدونة ${BRAND}">
  <meta property="og:description" content="${escapeHtml(post.description)}">
  <meta property="og:url" content="${url}">${image ? `
  <meta property="og:image" content="${escapeHtml(image.url)}">` : ''}
  <meta property="article:published_time" content="${post.publishDate}T06:00:00+03:00">
  <title>${escapeHtml(post.seoTitle)}</title>
  <link rel="stylesheet" href="../style.css">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
  <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <script type="application/ld+json">
${JSON.stringify(schema, null, 2)}
  </script>
</head>
<body>
  <!-- الهيدر -->
  <header class="header">
    <div class="header-inner">
      <a href="../index.html" class="logo">
        <img src="../images/brand/logo.png" alt="الطراز الأصيل - مفروشات فاخرة في الكويت" class="logo-img logo-img-full">
        <img src="../images/brand/logo-mobile.png" alt="الطراز الأصيل" class="logo-img logo-img-mobile">
      </a>
      <nav class="nav-links">
        <a href="/">الرئيسية</a>
${Object.values(FOCUS_CATEGORIES).map(c => `        <a href="/${c.path}">${c.label}</a>`).join('\n')}
      </nav>
    </div>
  </header>

  <div class="container static-page">
    <nav class="breadcrumb" aria-label="مسار التصفح">
      <a href="../index.html">الرئيسية</a>
      <span>/</span>
      <a href="index.html">المدونة</a>
      <span>/</span>
      <span aria-current="page">${escapeHtml(post.title)}</span>
    </nav>

    <section class="static-hero">
      <h1>${escapeHtml(post.title)}</h1>
    </section>
    <p class="article-meta">📅 <time datetime="${post.publishDate}">${arabicDate(post.publishDate)}</time> · ${info.icon} ${escapeHtml(info.label)}</p>
${figure}

    <div class="static-block article-body">
${post.body}
    </div>

    <div class="static-cta">
      <a href="#" target="_blank" rel="noopener" class="hero-btn" data-whatsapp-article-link>${escapeHtml(post.ctaText)}</a>
    </div>${cat ? `
    <p class="static-cta article-related" style="margin-top:0.8rem;">
      <a href="/${cat.path}">${info.icon} شاهد أعمال ${escapeHtml(info.label)} المنفذة ←</a>
    </p>` : ''}
${relatedHtml}
  </div>

  <!-- الشريط السفلي -->
  <div class="bottom-bar">
    <a href="#" target="_blank" rel="noopener" class="bottom-bar-btn bottom-bar-whatsapp" data-whatsapp-link>
      <span>📱</span> واتساب
    </a>
    <a href="#" class="bottom-bar-btn bottom-bar-call" data-call-link>
      <span>📞</span> اتصال
    </a>
  </div>

  <!-- الفوتر -->
  <footer class="footer">
    <p>© 2026 الطراز الأصيل — جميع الحقوق محفوظة</p>
    <p style="margin-top:5px; font-size:0.8rem;">للطلب والاستفسار: <a href="#" data-whatsapp-link>واتساب</a></p>
    <p style="margin-top:4px; font-size:0.75rem; opacity:0.65;">📍 الضجيج - مجمع غاليريا، الكويت</p>
    <p class="footer-links">
      <a href="../about.html">من نحن</a><span>·</span><a href="../delivery-payment.html">التوصيل والدفع</a><span>·</span><a href="../reviews.html">آراء العملاء</a><span>·</span><a href="index.html">المدونة</a>
    </p>
  </footer>

  <div class="toast" id="toast"></div>

  <script src="../script.js"></script>
  <script>
    document.addEventListener('DOMContentLoaded', () => {
      wireWhatsappLinks();
      document.querySelectorAll('[data-whatsapp-article-link]').forEach(el => {
        el.href = whatsappLink(${JSON.stringify(`مرحباً الطراز الأصيل، قرأت مقال «${post.title}» في المدونة. ${post.ctaMessage}`)});
      });
    });
  </script>
</body>
</html>
`;
}

function renderCards(published) {
  return published.map(p => {
    const info = categoryInfo(p.category);
    return `
      <a href="${p.slug}.html" class="blog-card">
        <span class="blog-card-tag">${info.icon} ${escapeHtml(info.label)}</span>
        <h2>${escapeHtml(p.title)}</h2>
        <p>${escapeHtml(p.summary)}</p>
        <div class="blog-card-meta">📅 ${arabicDate(p.publishDate)}</div>
      </a>`;
  }).join('\n');
}

function updateBlogIndex(published) {
  const html = fs.readFileSync(BLOG_INDEX, 'utf8');
  const start = '<!-- BLOG:AUTO:START -->';
  const end = '<!-- BLOG:AUTO:END -->';
  const a = html.indexOf(start);
  const b = html.indexOf(end);
  if (a === -1 || b === -1) throw new Error('❌ علامات BLOG:AUTO غير موجودة في blog/index.html');
  const out = html.slice(0, a + start.length) + renderCards(published) + '\n      ' + html.slice(b);
  if (out !== html) fs.writeFileSync(BLOG_INDEX, out, 'utf8');
}

function main() {
  const products = fs.existsSync(PRODUCTS_JSON) ? JSON.parse(fs.readFileSync(PRODUCTS_JSON, 'utf8')) : [];
  const all = loadAllPosts();
  const published = loadPublishedPosts();

  published.forEach(p => {
    if (!FOCUS_CATEGORIES[p.category]) throw new Error(`❌ ${p.file}: القسم ${p.category} ليس من أقسام تركيز الموقع`);
    const file = path.join(BLOG_DIR, `${p.slug}.html`);
    const html = renderPost(p, published, products);
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== html) fs.writeFileSync(file, html, 'utf8');
  });
  updateBlogIndex(published);

  const publishedSlugs = new Set(published.map(p => p.slug));
  const queued = all.filter(p => !publishedSlugs.has(p.slug)).sort((a, b) => a.publishDate.localeCompare(b.publishDate));
  console.log(`✅ ${published.length} مقال منشور — اليوم ${todayKuwait()}`);
  if (queued.length) {
    console.log(`🗓️ ${queued.length} مقال مجدول، القادم: «${queued[0].title}» بتاريخ ${queued[0].publishDate}`);
  } else {
    console.log('⚠️ لا توجد مقالات مجدولة — أضف مقالات جديدة في scripts/blog-posts/');
  }
}

main();

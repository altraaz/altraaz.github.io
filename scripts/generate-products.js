#!/usr/bin/env node
// ========================================================================
// generate-products.js
// يقرأ products.json ويولّد:
//   - صفحة HTML ثابتة لكل منتج تحت /product/
//   - صفحة ثابتة لكل قسم من أقسام التركيز (wijar/, screen-decor/, diwaniyat/, naqshat-hafr/, sajad/, tables/)
//   - أقسام الصفحة الرئيسية داخل index.html (بين علامتي HOME:START و HOME:END)
//   - sitemap.xml (يضم فقط الصفحات المستهدفة في جوجل)
//
// منتجات الكنب والستائر تُولَّد صفحاتها للزوار مع noindex
// ولا تدخل خريطة الموقع (انظر scripts/site-config.js).
//
// الاستخدام:  node scripts/generate-products.js
// (يُشغَّل تلقائياً عبر GitHub Action عند كل تعديل على products.json)
// ========================================================================

'use strict';

const fs = require('fs');
const path = require('path');
const { slugify } = require('./slugify.js');
const {
  SITE_URL, WHATSAPP_NUMBER, FOCUS_CATEGORIES, HOME_PRICES,
  categoryInfo, isIndexableCategory, categoryHref, defaultPriceUnit
} = require('./site-config.js');
const { loadPublishedPosts, todayKuwait } = require('./blog.js');
const { FONT_PRELOADS, LOGOS, siteImage, imgTag } = require('./html-parts.js');

const ROOT = path.join(__dirname, '..');
const PRODUCTS_JSON = path.join(ROOT, 'products.json');
const OUTPUT_DIR = path.join(ROOT, 'product');
const SITEMAP_PATH = path.join(ROOT, 'sitemap.xml');
const INDEX_PATH = path.join(ROOT, 'index.html');
const SLUGS_PATH = path.join(ROOT, 'product-slugs.json');
const DEFAULT_IMAGE = `${SITE_URL}/images/brand/logo.png`;
const BRAND = 'الطراز الأصيل';

// صفحات ثابتة تدخل خريطة الموقع (مقالات السجاد التركي والستائر مستبعدة لأنها خارج تركيز الموقع)
// (التاريخ يُحدَّث يدوياً عند تعديل محتوى الصفحة)
const STATIC_SITEMAP_PAGES = [
  { path: 'about.html', lastmod: '2026-12-20' },
  { path: 'delivery-payment.html', lastmod: '2026-12-20' }
];

// ---------------------------------------------------------------- أدوات
function escapeHtml(text) {
  if (text == null) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function whatsappLink(message) {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

function cleanPrice(price) {
  return String(price).replace(/[^\d.]/g, '') || '0';
}

// السعر المعروض يطابق السعر في البيانات المنظّمة (بالدينار الكويتي)
function displayPrice(price, unit) {
  const raw = String(price == null ? '' : price).trim();
  const withCurrency = /^[\d.]+$/.test(raw) ? `${raw} د.ك` : raw;
  return unit ? `${withCurrency} ${unit}` : withCurrency;
}

// وحدات التسعير المدعومة في البيانات المنظّمة (UN/CEFACT)
const UNIT_CODES = { 'للمتر': 'MTR', 'للمتر الطولي': 'MTR', 'للمتر المربع': 'MTK' };

function productUrl(p) {
  return `${SITE_URL}/product/${p.slug}.html`;
}

function productImages(p) {
  return ((p.images && p.images.length > 0) ? p.images : [p.image || DEFAULT_IMAGE]).map(siteImage);
}

function isIndexableProduct(p) {
  return isIndexableCategory(p.category) && !p.noindex && !p.canonicalOf;
}

// وصف جوجل: جمل كاملة ضمن الحد، بلا قص في وسط كلمة
function metaDescription(text, max = 155) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('، '));
  if (end > 90) return cut.slice(0, end) + '.';
  return cut.slice(0, cut.lastIndexOf(' ')) + '…';
}

// أدلة منشورة تخص القسم (المجدولة لا تظهر قبل موعدها)
function guidesFor(cat, posts, limit) {
  return posts.filter(p => p.category === cat).slice(0, limit)
    .map(p => `<li><a href="/blog/${p.slug}.html">${escapeHtml(p.title)}</a></li>`).join('\n        ');
}

function jsonLd(data) {
  return `<script type="application/ld+json">\n${JSON.stringify(data, null, 2)}\n  </script>`;
}

// ---------------------------------------------------------------- أجزاء مشتركة
function headCommon({ title, description, canonical, ogType, ogImage, robots }) {
  return `  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
${robots ? `  <meta name="robots" content="${robots}">\n` : ''}  <link rel="canonical" href="${canonical}">
  <meta property="og:type" content="${ogType}">
  <meta property="og:locale" content="ar_KW">
  <meta property="og:site_name" content="${BRAND}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${canonical}">
${ogImage ? `  <meta property="og:image" content="${ogImage}">\n` : ''}${FONT_PRELOADS}
  <link rel="stylesheet" href="/style.css">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
  <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`;
}

function navHtml(activeCat) {
  const links = Object.entries(FOCUS_CATEGORIES).map(([cat, c]) =>
    `<a href="/${c.path}"${cat === activeCat ? ' class="active" aria-current="page"' : ''}>${c.label}</a>`
  ).join('\n        ');
  return `<header class="header">
    <div class="header-inner">
      <a href="/" class="logo">
        ${LOGOS}
      </a>
      <nav class="nav-links">
        <a href="/">الرئيسية</a>
        ${links}
      </nav>
    </div>
  </header>`;
}

function footerHtml() {
  const wa = whatsappLink('مرحباً الطراز الأصيل، أرغب بالاستفسار');
  return `<div class="bottom-bar">
    <a href="${wa}" target="_blank" rel="noopener" class="bottom-bar-btn bottom-bar-whatsapp">
      <span>📱</span> واتساب
    </a>
    <a href="tel:+${WHATSAPP_NUMBER}" class="bottom-bar-btn bottom-bar-call">
      <span>📞</span> اتصال
    </a>
  </div>

  <footer class="footer">
    <p>© 2026 ${BRAND} — جميع الحقوق محفوظة</p>
    <p style="margin-top:4px; font-size:0.75rem; opacity:0.65;">📍 الضجيج - مجمع غاليريا، الكويت</p>
    <p style="margin-top:5px; font-size:0.8rem;">للطلب والاستفسار: <a href="${wa}" target="_blank" rel="noopener">واتساب</a></p>
    <p class="footer-links">
      <a href="/about.html">من نحن</a><span>·</span><a href="/delivery-payment.html">التوصيل والدفع</a><span>·</span><a href="/blog/index.html">المدونة</a>
    </p>
    <p class="footer-links">
      منتجات أخرى: <a href="/category.html?cat=kanab">كنب</a><span>·</span><a href="/category.html?cat=sitar">ستائر</a>
    </p>
  </footer>`;
}

const SIZES = {
  detail: '(max-width: 768px) calc(100vw - 64px), 560px',
  card: '(max-width: 600px) calc(100vw - 32px), 300px',
  thumb: '(max-width: 1200px) 50vw, 580px'
};

// الصورة الأولى في صفحة المنتج هي عنصر LCP: تُحمَّل فوراً بأولوية عالية، والباقي عند الحاجة
function renderGallery(imgs, altBase, eagerFirst) {
  const hasMultiple = imgs.length > 1;
  const slides = imgs.map((url, i) => `
        ${imgTag({ url, alt: `${altBase}${hasMultiple ? ' - صورة ' + (i + 1) : ''}`, cls: 'gallery-img', sizes: eagerFirst ? SIZES.detail : SIZES.card, priority: i === 0 && eagerFirst })}`).join('');
  const dots = hasMultiple ? `
      <div class="gallery-dots">
        ${imgs.map((_, i) => `<span class="gallery-dot${i === 0 ? ' active' : ''}"></span>`).join('')}
      </div>` : '';
  const counter = hasMultiple ? `<span class="gallery-counter">1/${imgs.length}</span>` : '';
  const arrows = hasMultiple ? `
      <button type="button" class="gallery-arrow gallery-prev" aria-label="الصورة السابقة">‹</button>
      <button type="button" class="gallery-arrow gallery-next" aria-label="الصورة التالية">›</button>` : '';
  return `<div class="gallery-track">${slides}
      </div>${dots}${counter}${arrows}`;
}

function thumbCard(p, eager) {
  const img = productImages(p)[0];
  return `
      <a href="/product/${p.slug}.html" class="thumb-card">
        <div class="thumb-img-wrap">
          ${imgTag({ url: img, alt: escapeHtml(p.name), sizes: SIZES.thumb, lazy: eager !== true })}
        </div>
        <div class="thumb-title">${escapeHtml(p.name)}</div>
      </a>`;
}

function productCard(p) {
  const imgs = productImages(p);
  return `
    <article class="product-card">
      <div class="product-gallery">
        ${renderGallery(imgs, escapeHtml(p.name), false)}
      </div>
      <div class="product-body">
        <h3 class="product-name"><a href="/product/${p.slug}.html">${escapeHtml(p.name)}</a></h3>
        <p class="product-desc">${escapeHtml(p.description || '')}</p>
        <div class="product-footer">
          <span class="product-price">${escapeHtml(displayPrice(p.price, p.priceUnit))}</span>
          <a href="${whatsappLink('مرحباً الطراز الأصيل، أريد الاستفسار عن: ' + p.name)}" target="_blank" rel="noopener" class="whatsapp-btn">📱 واتساب</a>
        </div>
      </div>
    </article>`;
}

const ORDER_STEPS = [
  'أرسل لنا عبر واتساب مقاس المكان وصورة له، والتصميم الذي يعجبك من الصور.',
  'نؤكد معك التصميم واللون والسعر النهائي عبر واتساب قبل التنفيذ.',
  'التوصيل والتركيب داخل الكويت، والدفع كاش عند الاستلام.'
];

// ---------------------------------------------------------------- صفحة المنتج
function renderProductPage(product, allProducts, posts) {
  const imgs = productImages(product);
  const info = categoryInfo(product.category);
  const indexable = isIndexableProduct(product);
  const catHref = categoryHref(product.category);
  const titleFull = `${product.name} | ${info.titleSuffix || `${info.label} الكويت`}`;
  const title = titleFull.length <= 48 ? `${titleFull} - ${BRAND}` : titleFull;
  const description = product.description
    ? metaDescription(product.description)
    : `${product.name} من ${BRAND} في الكويت. اطلب عبر واتساب.`;
  const url = productUrl(product);
  // العمل نفسه منشور مرتين: الرابط الأساسي للنسخة الأكمل حتى لا يتنافس الرابطان
  const main = product.canonicalOf && allProducts.find(p => p.id === product.canonicalOf);
  const canonical = main ? productUrl(main) : url;
  const specs = Object.entries(product.specs || {});

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: info.label, item: `${SITE_URL}${catHref}` },
      { '@type': 'ListItem', position: 3, name: product.name, item: url }
    ]
  };
  const productSchema = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.description || product.name,
    image: imgs,
    sku: `ALTRAAZ-${product.id}`,
    brand: { '@type': 'Brand', name: BRAND },
    category: info.label,
    ...(specs.length ? { additionalProperty: specs.map(([name, value]) => ({ '@type': 'PropertyValue', name, value })) } : {}),
    offers: {
      '@type': 'Offer',
      url,
      priceCurrency: 'KWD',
      price: cleanPrice(product.price),
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: BRAND },
      // التوصيل والتركيب مجاني داخل الكويت
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingRate: { '@type': 'MonetaryAmount', value: 0, currency: 'KWD' },
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'KW' },
        // مدة التوصيل مطابقة لصفحة التوصيل والدفع: من 1 إلى 3 أيام عمل إجمالاً
        // (تجهيز 0–1 يوم + نقل 1–2 يوم)
        deliveryTime: {
          '@type': 'ShippingDeliveryTime',
          handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
          transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 2, unitCode: 'DAY' }
        }
      },
      // القطع مفصّلة حسب الطلب فلا تُسترجع؛ عيوب التصنيع تُعالج على حساب المحل (موضّح في صفحة التوصيل والدفع)
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'KW',
        returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted'
      }
    }
  };
  const unitCode = UNIT_CODES[product.priceUnit];
  if (unitCode) {
    productSchema.offers.priceSpecification = {
      '@type': 'UnitPriceSpecification',
      price: cleanPrice(product.price),
      priceCurrency: 'KWD',
      referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode }
    };
  }

  const related = allProducts
    .filter(p => p.category === product.category && p.id !== product.id && !p.canonicalOf);
  // أعمال مختلفة لكل منتج (التالية له في القسم) بدل تكرار أول أربعة في كل الصفحات
  const at = related.findIndex(p => p.id > product.id);
  const relatedItems = at < 0 ? related.slice(0, 4) : [...related.slice(at), ...related.slice(0, at)].slice(0, 4);
  const guides = guidesFor(product.category, posts, 2);
  const relatedHtml = relatedItems.length ? `
    <section class="home-section related-products">
      <div class="section-header">
        <h2>أعمال مشابهة</h2>
        <a href="${catHref}" class="section-more">عرض الكل ←</a>
      </div>
      <div class="cat-preview-grid">${relatedItems.map(p => thumbCard(p)).join('')}
      </div>
    </section>` : '';

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
${headCommon({ title, description, canonical, ogType: 'product', ogImage: imgs[0], robots: indexable || main ? null : 'noindex, follow' })}
  ${jsonLd([breadcrumb, productSchema])}
</head>
<body>
  ${navHtml(product.category)}

  <main class="container">
    <nav class="breadcrumb" aria-label="مسار التصفح">
      <a href="/">الرئيسية</a>
      <span>/</span>
      <a href="${catHref}">${info.icon} ${info.label}</a>
      <span>/</span>
      <span aria-current="page">${escapeHtml(product.name)}</span>
    </nav>

    <div class="product-detail">
      <div class="product-gallery product-gallery-detail">
        ${renderGallery(imgs, escapeHtml(product.name), true)}
      </div>
      <div class="product-body product-body-detail">
        <span class="product-category">${info.icon} ${info.label}</span>
        <h1 class="product-name product-name-detail">${escapeHtml(product.name)}</h1>
        <p class="product-desc product-desc-detail">${escapeHtml(product.description || '').replace(/\n/g, '<br>')}</p>
        <dl class="product-specs">
          ${[...specs, ...(isIndexableCategory(product.category) ? [['التوصيل والتركيب', 'مجاني داخل الكويت']] : [])].map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('\n          ')}
        </dl>
        <div class="product-footer product-footer-detail">
          <span class="product-price">${escapeHtml(displayPrice(product.price, product.priceUnit))}</span>
          <a href="${whatsappLink('مرحباً الطراز الأصيل، أريد الاستفسار عن: ' + product.name)}" target="_blank" rel="noopener" class="whatsapp-btn">📱 اطلب عبر واتساب</a>
        </div>
      </div>
    </div>${guides ? `
    <section class="landing-text product-guides">
      <h2>قبل أن تطلب</h2>
      <ul>
        ${guides}
      </ul>
    </section>` : ''}
${relatedHtml}
  </main>

  ${footerHtml()}

  <script src="/script.js"></script>
  <script>
    document.addEventListener('DOMContentLoaded', () => { initGalleries(document); });
  </script>
</body>
</html>
`;
}

// ---------------------------------------------------------------- صفحة القسم
function renderCategoryLanding(cat, products, posts) {
  const c = FOCUS_CATEGORIES[cat];
  const url = `${SITE_URL}/${c.path}`;
  const hasProducts = products.length > 0;
  const ogImage = hasProducts ? productImages(products[0])[0] : null;

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: c.label, item: url }
    ]
  };
  const schemas = [breadcrumb];
  if (hasProducts) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: c.h1,
      itemListElement: products.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: productUrl(p) }))
    });
  }

  const relatedLinks = c.related.map(r =>
    `<a href="/${FOCUS_CATEGORIES[r].path}" class="section-more">${FOCUS_CATEGORIES[r].icon} ${FOCUS_CATEGORIES[r].label}</a>`
  ).join('\n        ');

  const grid = hasProducts
    ? `<div class="products-grid">${products.map(productCard).join('')}
    </div>`
    : `<p class="landing-empty">صور أعمال هذا القسم تُضاف قريباً. أرسل لنا مقاس المكان عبر <a href="${whatsappLink('مرحباً الطراز الأصيل، أريد الاستفسار عن ' + c.label)}" target="_blank" rel="noopener">واتساب</a> ونرسل لك نماذج من أعمالنا.</p>`;

  const guides = guidesFor(cat, posts, 4);
  const faqHtml = (c.faq || []).map(([q, a]) => `<h3>${q}</h3>
      <p>${a}</p>`).join('\n      ');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
${headCommon({ title: c.title, description: c.description, canonical: url, ogType: 'website', ogImage, robots: hasProducts ? null : 'noindex, follow' })}
  ${jsonLd(schemas)}
</head>
<body>
  ${navHtml(cat)}

  <section class="cat-hero">
    <h1>${c.h1}</h1>
    <p>${escapeHtml(c.description.split('.')[0])}</p>
  </section>

  <main class="container">
    <nav class="breadcrumb" aria-label="مسار التصفح">
      <a href="/">الرئيسية</a>
      <span>/</span>
      <span aria-current="page">${c.label}</span>
    </nav>

    <div class="landing-text">
      ${c.intro.map(t => `<p>${t}</p>`).join('\n      ')}
      <h2>${c.specsTitle}</h2>
      <ul>
        ${c.specs.map(s => `<li>${s}</li>`).join('\n        ')}
      </ul>
    </div>

    <section class="home-section">
      <div class="section-header">
        <h2>${c.icon} أعمال ${c.label}</h2>
      </div>
      ${grid}
    </section>

    <div class="landing-text">
      <h2>طريقة الطلب</h2>
      <ol>
        ${ORDER_STEPS.map(s => `<li>${s}</li>`).join('\n        ')}
      </ol>
      <p><a href="${whatsappLink('مرحباً الطراز الأصيل، أريد الاستفسار عن ' + c.label)}" target="_blank" rel="noopener" class="whatsapp-btn">📱 اطلب عبر واتساب</a></p>
    </div>${faqHtml ? `

    <div class="landing-text landing-faq">
      <h2>أسئلة شائعة عن ${c.label}</h2>
      ${faqHtml}
    </div>` : ''}${guides ? `

    <div class="landing-text">
      <h2>أدلة تساعدك قبل الطلب</h2>
      <ul>
        ${guides}
      </ul>
    </div>` : ''}

    <div class="landing-related">
      <h2>أقسام ذات صلة</h2>
      <div class="landing-related-links">
        ${relatedLinks}
      </div>
    </div>
  </main>

  ${footerHtml()}

  <script src="/script.js"></script>
  <script>
    document.addEventListener('DOMContentLoaded', () => { initGalleries(document); });
  </script>
</body>
</html>
`;
}

// ---------------------------------------------------------------- الصفحة الرئيسية
function renderHomeSections(byCat, posts) {
  const sections = Object.entries(FOCUS_CATEGORIES).map(([cat, c], i) => {
    const items = byCat[cat];
    const body = items.length
      ? `<div class="cat-preview-grid">${items.slice(-4).reverse().map(p => thumbCard(p, i === 0)).join('')}
        </div>`
      : `<p class="landing-empty">${escapeHtml(c.description)}</p>`;
    return `
      <section class="home-section">
        <div class="section-header">
          <h2>${c.icon} ${c.label}</h2>
          <a href="/${c.path}" class="section-more">عرض القسم ←</a>
        </div>
        ${body}
      </section>`;
  }).join('\n');
  return sections + `

      <section class="landing-text">
        <h2>الأسعار</h2>
        <dl class="product-specs">
          ${HOME_PRICES.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('\n          ')}
        </dl>
        <p style="margin-top:0.9rem;">السعر النهائي يتأكد بعد أخذ المقاس واختيار التصميم. التوصيل والتركيب مجاني داخل الكويت، والدفع كاش عند الاستلام.</p>
      </section>

      <section class="landing-text">
        <h2>أدلة قبل الطلب</h2>
        <ul>
          ${posts.slice(0, 7).map(p => `<li><a href="/blog/${p.slug}.html">${escapeHtml(p.title)}</a></li>`).join('\n          ')}
        </ul>
      </section>`;
}

function updateHomepage(byCat, posts) {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  const start = '<!-- HOME:START -->';
  const end = '<!-- HOME:END -->';
  const a = html.indexOf(start);
  const b = html.indexOf(end);
  if (a === -1 || b === -1) {
    console.warn('⚠️ علامات HOME:START/HOME:END غير موجودة في index.html — لم تُحدَّث الرئيسية');
    return false;
  }
  const out = html.slice(0, a + start.length) + renderHomeSections(byCat, posts) + '\n      ' + html.slice(b);
  return writeIfChanged(INDEX_PATH, out);
}

// ---------------------------------------------------------------- خريطة الموقع
// تاريخ آخر تعديل المسجّل سابقاً لكل رابط (حتى لا يتغير lastmod إلا عند تغيّر محتوى الصفحة فعلاً)
function previousLastmods() {
  const map = {};
  if (!fs.existsSync(SITEMAP_PATH)) return map;
  const xml = fs.readFileSync(SITEMAP_PATH, 'utf8');
  const re = /<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g;
  let m;
  while ((m = re.exec(xml))) map[m[1]] = m[2];
  return map;
}

// يكتب الملف فقط إذا تغيّر محتواه، ويرجع true عند التغيير
function writeIfChanged(file, content) {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === content) return false;
  fs.writeFileSync(file, content, 'utf8');
  return true;
}

function buildSitemap(indexableProducts, indexableCats, changed) {
  const today = todayKuwait();
  const prev = previousLastmods();
  const lastmodFor = (loc, didChange) => (didChange || !prev[loc]) ? today : prev[loc];
  const entries = [];
  const home = `${SITE_URL}/`;
  entries.push({ loc: home, lastmod: lastmodFor(home, changed.home) });
  indexableCats.forEach(cat => {
    const loc = `${SITE_URL}/${FOCUS_CATEGORIES[cat].path}`;
    entries.push({ loc, lastmod: lastmodFor(loc, changed.cats.has(cat)) });
  });
  indexableProducts.forEach(p => {
    const loc = productUrl(p);
    entries.push({ loc, lastmod: lastmodFor(loc, changed.products.has(p.id)), images: productImages(p) });
  });

  // المدونة: الصفحة الرئيسية للمدونة + المقالات المنشورة بتاريخ نشرها
  const posts = loadPublishedPosts();
  const blogIndex = `${SITE_URL}/blog/index.html`;
  entries.push(posts.length ? { loc: blogIndex, lastmod: posts.map(p => p.updatedDate || p.publishDate).sort().pop() } : { loc: blogIndex });
  posts.forEach(p => entries.push({ loc: `${SITE_URL}/blog/${p.slug}.html`, lastmod: p.updatedDate || p.publishDate }));

  STATIC_SITEMAP_PAGES.forEach(pg => entries.push({ loc: `${SITE_URL}/${pg.path}`, lastmod: pg.lastmod }));

  const xml = entries.map(e => `  <url>
    <loc>${e.loc}</loc>${e.lastmod ? `\n    <lastmod>${e.lastmod}</lastmod>` : ''}${(e.images || []).map(u => `\n    <image:image><image:loc>${u}</image:loc></image:image>`).join('')}
  </url>`).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${xml}
</urlset>
`;
}

// ---------------------------------------------------------------- التشغيل
function main() {
  if (!fs.existsSync(PRODUCTS_JSON)) {
    console.error('❌ products.json غير موجود في:', PRODUCTS_JSON);
    process.exit(1);
  }

  const products = JSON.parse(fs.readFileSync(PRODUCTS_JSON, 'utf8'));

  // الرابط ثابت: إذا كان للمنتج slug محفوظ يبقى كما هو حتى لو تغيّر اسمه
  // (المحفوظ في product-slugs.json يكفي، فتعديل الاسم من لوحة الإدارة لا يغيّر الرابط المفهرس)
  const savedSlugs = fs.existsSync(SLUGS_PATH) ? JSON.parse(fs.readFileSync(SLUGS_PATH, 'utf8')) : {};
  products.forEach(p => { p.slug = p.slug || savedSlugs[p.id] || slugify(p.name, p.id); });
  const posts = loadPublishedPosts();
  // المنتج المضاف من لوحة الإدارة بدون وحدة سعر يأخذ وحدة قسمه (مثلاً «للمتر الطولي» للسجاد)
  // حتى يطابق السعر المعروض السعر في البيانات المنظّمة
  products.forEach(p => { if (!p.priceUnit && defaultPriceUnit(p.category)) p.priceUnit = defaultPriceUnit(p.category); });

  // صفحات المنتجات
  // lastmod للمنتج يتغير فقط عند تغيّر بياناته (الاسم، الوصف، السعر، الصور) لا عند تغيّر القالب
  const dataOf = html => { const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/); return m ? m[1] : ''; };
  const before = {};
  if (fs.existsSync(OUTPUT_DIR)) fs.readdirSync(OUTPUT_DIR).forEach(f => { before[f] = dataOf(fs.readFileSync(path.join(OUTPUT_DIR, f), 'utf8')); });
  const changedProducts = new Set();
  if (fs.existsSync(OUTPUT_DIR)) fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  products.forEach(p => {
    const html = renderProductPage(p, products, posts);
    if (before[`${p.slug}.html`] !== dataOf(html)) changedProducts.add(p.id);
    fs.writeFileSync(path.join(OUTPUT_DIR, `${p.slug}.html`), html, 'utf8');
  });

  // صفحات الأقسام المستهدفة
  const byCat = {};
  Object.keys(FOCUS_CATEGORIES).forEach(cat => {
    byCat[cat] = products.filter(p => p.category === cat && !p.noindex && !p.canonicalOf);
  });
  const indexableCats = [];
  const changedCats = new Set();
  Object.keys(FOCUS_CATEGORIES).forEach(cat => {
    const dir = path.join(ROOT, FOCUS_CATEGORIES[cat].path);
    fs.mkdirSync(dir, { recursive: true });
    if (writeIfChanged(path.join(dir, 'index.html'), renderCategoryLanding(cat, byCat[cat], posts))) changedCats.add(cat);
    // قسم بلا أعمال يبقى noindex وخارج الخريطة حتى تُضاف صوره (تجنّباً للصفحات الفارغة)
    if (byCat[cat].length > 0) indexableCats.push(cat);
  });

  const homeChanged = updateHomepage(byCat, posts);

  const indexableProducts = products.filter(isIndexableProduct);
  fs.writeFileSync(SITEMAP_PATH, buildSitemap(indexableProducts, indexableCats, { home: homeChanged, cats: changedCats, products: changedProducts }), 'utf8');

  const slugMap = {};
  products.forEach(p => { slugMap[p.id] = p.slug; });
  fs.writeFileSync(SLUGS_PATH, JSON.stringify(slugMap, null, 2), 'utf8');

  console.log(`✅ ${products.length} صفحة منتج (${indexableProducts.length} منها في جوجل)`);
  console.log(`✅ أقسام في خريطة الموقع: ${indexableCats.join(', ') || 'لا شيء'}`);
  const pending = Object.keys(FOCUS_CATEGORIES).filter(c => !indexableCats.includes(c));
  if (pending.length) console.log(`ℹ️ أقسام بانتظار الصور (noindex مؤقتاً): ${pending.join(', ')}`);
}

main();

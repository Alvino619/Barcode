import type { StorefrontData, StorefrontImage } from "../server/storefront";

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

function Image({ image, alt, priority = false }: { image: StorefrontImage; alt: string; priority?: boolean }) {
  return (
    <img
      src={`/media/${encodeURIComponent(image.key)}`}
      width={image.width}
      height={image.height}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
    />
  );
}

function httpsUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export default function Storefront({ data }: { data: StorefrontData }) {
  const { store, categories, products, banners, gallery } = data;
  const name = store?.name || "Florist";
  const whatsapp = store?.whatsapp && /^\+?[1-9]\d{7,14}$/.test(store.whatsapp)
    ? `https://wa.me/${store.whatsapp.replace(/^\+/, "")}` : null;
  const socials = [
    ["Instagram", httpsUrl(store?.instagramUrl ?? null)],
    ["Facebook", httpsUrl(store?.facebookUrl ?? null)],
    ["TikTok", httpsUrl(store?.tiktokUrl ?? null)],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));
  const banner = banners[0];

  return (
    <>
      <a className="skip-link" href="#judul">Langsung ke konten</a>
      <header className="site-header"><div className="container header-inner">
        <a className="brand" href="#beranda" aria-label={`${name}, kembali ke beranda`}><img src="/assets/flowfe-logo.jpg" width={1024} height={1024} alt={name} /></a>
        <nav aria-label="Navigasi utama"><ul className="nav-list">
          <li><a href="#tentang">Tentang</a></li><li><a href="#koleksi">Koleksi</a></li><li><a href="#galeri">Galeri</a></li><li><a href="#keunggulan">Keunggulan</a></li><li><a href="#testimoni">Testimoni</a></li><li><a href="#cara-pesan">Cara pesan</a></li><li><a href="#faq">FAQ</a></li><li><a href="#kontak">Kontak</a></li>
        </ul></nav>
        <a className="button button-small" href="#kontak">Hubungi kami <span aria-hidden="true">↗</span></a>
      </div></header>
      <main>
        <section id="beranda" className="hero container">
          <div className="hero-copy"><p className="eyebrow"><span /> FLORIST</p><h1 id="judul" tabIndex={-1}>{name}</h1>
            {store?.description && <p className="lead">{store.description}</p>}
            <div className="actions"><a className="button" href="#kontak">Hubungi kami <span aria-hidden="true">↗</span></a><a className="text-link" href="#koleksi">Lihat koleksi <span aria-hidden="true">→</span></a></div>
          </div>
          {banner && <div className="hero-visual media-placeholder" style={{ overflow: "hidden" }}><Image image={banner.image} alt={banner.alt} priority /></div>}
        </section>
        {banner?.caption && <div className="container"><p>{banner.caption}</p></div>}
        {banners.length > 1 && <div className="container product-grid">{banners.slice(1).map(item => <figure key={item.id} style={{ margin: 0 }}><div className="media-placeholder product-media"><Image image={item.image} alt={item.alt} /></div>{item.caption && <figcaption>{item.caption}</figcaption>}</figure>)}</div>}
        <section id="tentang" className="section about"><div className="container split"><div><p className="eyebrow">01 / TENTANG</p><h2>Tentang <em>{name}.</em></h2></div><div className="about-copy">{store?.description ? <p>{store.description}</p> : <p>Profil toko belum tersedia.</p>}</div></div></section>
        <section id="koleksi" className="section container"><div className="section-heading"><div><p className="eyebrow">02 / KOLEKSI</p><h2>Temukan <em>koleksi.</em></h2></div></div>
          {categories.length > 0 && <div aria-label="Kategori"><h3>Kategori</h3><ul>{categories.map(category => <li key={category.id}><strong>{category.name}</strong>{category.description && <> — {category.description}</>}</li>)}</ul></div>}
          {products.length ? <div className="product-grid">{products.map(product => <article className="product-card" key={product.id}>
            {product.images[0] && <div className="media-placeholder product-media"><Image image={product.images[0]} alt={product.name} /></div>}
            <div className="card-caption"><h3>{product.name}</h3><span>{product.categoryName}</span></div>
            <p>{rupiah.format(product.priceIdr)}{!product.available && <> · Tidak tersedia</>}</p>{product.description && <p>{product.description}</p>}
            {product.images.length > 1 && <div className="product-grid">{product.images.slice(1).map(image => <div className="media-placeholder product-media" key={image.key}><Image image={image} alt={product.name} /></div>)}</div>}
          </article>)}</div> : <p>Belum ada produk tersedia.</p>}
        </section>
        <section id="galeri" className="section gallery-section"><div className="container"><div className="section-heading"><div><p className="eyebrow">03 / GALERI</p><h2>Dalam <em>bingkai.</em></h2></div></div>
          {gallery.length ? <div className="gallery-grid">{gallery.map((item, index) => <figure key={item.id} style={{ margin: 0 }}><div className={`media-placeholder ${index === 0 ? "gallery-large" : "gallery-small"}`}><Image image={item.image} alt={item.alt} /></div>{item.caption && <figcaption>{item.caption}</figcaption>}</figure>)}</div> : <p>Galeri belum tersedia.</p>}
        </div></section>
        <section id="keunggulan" className="section container split feature-section"><div><p className="eyebrow">04 / KEUNGGULAN</p><h2>Lebih dekat <em>dengan kami.</em></h2></div><div className="detail-line"><p>Keunggulan belum tersedia.</p></div></section>
        <section id="testimoni" className="section testimonial"><div className="container split"><div><p className="eyebrow">05 / TESTIMONI</p><h2>Cerita dari <em>pelanggan.</em></h2></div><div className="testimonial-content"><p>Testimoni pelanggan belum tersedia.</p></div></div></section>
        <section id="cara-pesan" className="section container split"><div><p className="eyebrow">06 / CARA PESAN</p><h2>Mulai dari <em>sebuah pesan.</em></h2></div><div><p>Informasi cara pemesanan belum tersedia.</p><a className="text-link" href="#kontak">Lihat informasi kontak <span aria-hidden="true">→</span></a></div></section>
        <section id="faq" className="section faq-section"><div className="container split"><div><p className="eyebrow">07 / FAQ</p><h2>Pertanyaan <em>yang sering diajukan.</em></h2></div><div><p>Informasi belum tersedia.</p></div></div></section>
        <section id="kontak" className="section contact"><div className="container"><p className="eyebrow">08 / KONTAK</p><div className="contact-heading"><h2>Mari terhubung <em>dengan kami.</em></h2></div><div className="contact-grid">
          {store?.address && <div><h3>Alamat</h3><p>{store.address}</p></div>}
          {store?.openingHours && <div><h3>Jam operasional</h3><p>{store.openingHours}</p></div>}
          {whatsapp && <div><h3>WhatsApp</h3><p><a href={whatsapp}>{store?.whatsapp}</a></p></div>}
          {socials.length > 0 && <div><h3>Media sosial</h3>{socials.map(([label, url]) => <p key={label}><a href={url}>{label}</a></p>)}</div>}
          {!store?.address && !store?.openingHours && !whatsapp && socials.length === 0 && <p>Informasi kontak belum tersedia.</p>}
        </div></div></section>
      </main>
      <footer><div className="container footer-inner"><span>{name} · Florist</span><a href="#beranda">Kembali ke atas ↑</a></div></footer>
    </>
  );
}

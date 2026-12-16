import { Link, useParams, useSearchParams } from "react-router";
import { Row, Col } from "react-bootstrap";
import Product from "../components/Product";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Paginate from "../components/Paginate";
import Meta from "../components/Meta";
import ListTools from "../components/ListTools";
import AdminHome from "../components/AdminHome";
import { readFilters, filtersQuery } from "../utils/listFilters";
import useStore from "../hooks/useStore";
import useMoney from "../hooks/useMoney";
import {
 useGetProductsQuery,
 useGetTopProductsQuery,
 useGetCategoriesQuery,
 useGetBrandsQuery,
} from "../slices/productsApi";
import { useGetSessionQuery } from "../slices/usersApi";
import { errorMessage } from "../utils/format";

const PAY_NAMES = { mpesa: "M-Pesa", paypal: "PayPal or card", manual: "bank transfer" };

// "M-Pesa, PayPal or card or bank transfer", from what the store takes.
const payList = (methods) => {
 const names = Object.keys(PAY_NAMES)
  .filter((k) => methods?.[k])
  .map((k) => PAY_NAMES[k]);
 if (names.length <= 1) return names[0] ?? "";
 return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
};

// The big opening block: the store's headline and its top-rated product.
const Hero = () => {
 const { storeName, hero, tagline, productRequests, paymentMethods, displayCurrency } = useStore();
 const { browsePrice } = useMoney();
 const { data: top } = useGetTopProductsQuery();
 const { data: brands = [] } = useGetBrandsQuery();
 const pick = top?.[0];
 // A custom headline shows as written; with none, the built-in two lines.
 const title = hero?.title || "Shop the world.";
 const highlight = hero?.title ? hero?.highlight : hero?.highlight || "Delivered to your door.";
 const text =
  hero?.text || "Genuine products at fair prices, with delivery you can follow every step of the way.";
 const shortTagline = tagline && tagline.length <= 70 ? tagline : "";
 const words = (storeName || "").trim().split(/\s+/);
 const nameTail = words.at(-1) ?? "";
 const nameHead = words.slice(0, -1).join(" ");
 // A short tagline, or what a buyer most wants to know: how they pay.
 const subline =
  shortTagline ||
  [displayCurrency && `Prices in ${displayCurrency}`, paymentMethods?.mpesa && "Pay with M-Pesa"]
   .filter(Boolean)
   .join(" · ");

 return (
  <section className='hero'>
   <div className='hero-text'>
    {/* The store's name as a small lockup, its last word in the accent. */}
    {storeName && (
     <div className='hero-brand' data-testid='hero-name'>
      <span className='hero-brand-mark' aria-hidden='true'>
       <i className='fas fa-globe-africa'></i>
      </span>
      <span className='hero-brand-text'>
       <span className='hero-brand-name'>
        {nameHead}
        {nameHead && " "}
        <em>{nameTail}</em>
       </span>
       {subline && <small>{subline}</small>}
      </span>
     </div>
    )}
    <h1>
     {title}
     {highlight && (
      <>
       <br />
       <em>{highlight}</em>
      </>
     )}
    </h1>
    <p className='lead'>{text}</p>
    <div className='hero-cta'>
     <a href='#products' className='btn btn-primary btn-lg'>
      Start shopping
     </a>
     {productRequests && (
      <Link to='/request' className='btn btn-outline-secondary btn-lg'>
       Request any product
      </Link>
     )}
    </div>
    {brands.length >= 2 && (
     <div className='hero-brands' data-testid='hero-brands'>
      <small>Brands in the shop</small>
      <div className='hero-brand-list'>
       {brands.slice(0, 6).map((b) => (
        <Link key={b.name} to={`/search/${encodeURIComponent(b.name)}`} className='brand-pill'>
         {b.name}
        </Link>
       ))}
      </div>
     </div>
    )}
   </div>
   <div className='hero-pic'>
    {pick && (
     <>
      <Link to={`/product/${pick._id}`} tabIndex={-1} aria-hidden='true'>
       <img src={pick.image} alt='' />
      </Link>
      <Link to={`/product/${pick._id}`} className='float-chip chip-bottom'>
       <span className='dot'></span>
       <span className='chip-text'>
        <small>Top rated</small>
        <b>{pick.name}</b>
       </span>
       <span className='chip-price'>{browsePrice(pick.price)}</span>
      </Link>
      {paymentMethods?.mpesa && (
       <div className='float-chip chip-top'>
        <small>Pay with</small> <b className='mpesa'>M-PESA</b>
       </div>
      )}
     </>
    )}
   </div>
  </section>
 );
};

// Four short promises, each true of this store's settings.
const Trust = () => {
 const { paymentMethods, displayCurrency, deliveryZones, productRequests, contact } = useStore();
 const items = [
  paymentMethods?.mpesa
   ? ["fas fa-mobile-alt", "Pay with M-Pesa", "A prompt on your phone, no card needed"]
   : ["fas fa-lock", "Safe checkout", `Pay by ${payList(paymentMethods) || "card"}`],
  displayCurrency && ["fas fa-tag", `Prices in ${displayCurrency}`, "The price you see is the price you pay"],
  [
   "fas fa-truck",
   "Tracked delivery",
   deliveryZones?.length > 0 ? `To ${deliveryZones.length} delivery ${deliveryZones.length === 1 ? "area" : "areas"}` : "Follow each step from your account",
  ],
  productRequests
   ? ["fas fa-search-plus", "Can't find it?", "Send us a link and we'll price it"]
   : contact?.whatsapp && ["fab fa-whatsapp", "Questions?", "Message us on WhatsApp"],
 ].filter(Boolean);
 return (
  <section className='trust'>
   {items.map(([icon, title, note]) => (
    <div key={title} className='trust-item'>
     <span className='trust-icon'>
      <i className={icon}></i>
     </span>
     <b>{title}</b>
     <small>{note}</small>
    </div>
   ))}
  </section>
 );
};

const HowItWorks = () => {
 const { productRequests, displayCurrency, paymentMethods } = useStore();
 const steps = [
  productRequests
   ? ["Pick or paste a link", "From our shop, or any shop online"]
   : ["Pick a product", "Browse the latest products"],
  [displayCurrency ? `Pay in ${displayCurrency}` : "Pay securely", payList(paymentMethods)],
  ["We get it ready", "Track every step from your account"],
  ["At your door", "Delivered to your area"],
 ];
 return (
  <section className='how'>
   <h2 className='section-title'>How it works</h2>
   <ol className='steps'>
    {steps.map(([title, note], i) => (
     <li key={title}>
      <span className='step-no'>{i + 1}</span>
      <b>{title}</b>
      {note && <small>{note}</small>}
     </li>
    ))}
   </ol>
  </section>
 );
};

const RequestTile = () => (
 <Link to='/request' className='ask-tile'>
  <span className='ask-icon'>
   <i className='fas fa-plus'></i>
  </span>
  <b>Can't find it?</b>
  <p>Paste a link from any shop and we'll send you a price.</p>
  <span className='btn btn-light btn-sm'>Request a product</span>
 </Link>
);

// A strip of tappable tiles, one per category, under the banner.
// On a phone it scrolls sideways.
const CategoryRow = () => {
 const { data: categories } = useGetCategoriesQuery();
 if (!categories || categories.length < 2) return null;
 return (
  <nav className='cat-row' aria-label='Shop by category'>
   <h2 className='section-title'>Shop by category</h2>
   <ul className='cat-tiles'>
    {categories.map((c) => (
     <li key={c.name}>
      <Link to={`/category/${encodeURIComponent(c.name)}`} className='cat-tile'>
       <span className='cat-pic'>{c.image && <img src={c.image} alt='' loading='lazy' />}</span>
       <b>{c.name}</b>
       <small>
        {c.count} {c.count === 1 ? "item" : "items"}
       </small>
      </Link>
     </li>
    ))}
   </ul>
  </nav>
 );
};

// A search with no match: offer to find it for them, and show what's popular.
const NoMatch = ({ keyword }) => {
 const { productRequests } = useStore();
 const { data: top } = useGetTopProductsQuery();
 const popular = (top ?? []).slice(0, 4);
 return (
  <div className='no-match'>
   <div className='no-match-ask'>
    <b>We don't stock "{keyword}" yet.</b>
    {productRequests ? (
     <>
      <p>Send us a link from any shop and we'll get you a price.</p>
      <Link to={`/request?q=${encodeURIComponent(keyword)}`} className='btn btn-primary'>
       Ask us to find it
      </Link>
     </>
    ) : (
     <p>Try another word, or browse the categories.</p>
    )}
   </div>
   {popular.length > 0 && (
    <>
     <h3 className='section-subtitle'>Popular right now</h3>
     <Row className='g-3 g-md-4'>
      {popular.map((product) => (
       <Col key={product._id} xs={6} md={4} lg={3}>
        <Product product={product} />
       </Col>
      ))}
     </Row>
    </>
   )}
  </div>
 );
};

const HomeScreen = () => {
 const { keyword = "", category = "", pageNumber = 1 } = useParams();
 const [params] = useSearchParams();
 const { productRequests } = useStore();
 const filters = readFilters(params);
 const narrowed = Boolean(filters.minPrice || filters.maxPrice || filters.inStock);
 const { data: userInfo } = useGetSessionQuery();
 const front = !keyword && !category && Number(pageNumber) === 1;
 // Admins aren't shopping: their front page is the dashboard. Any filter, or
 // ?shop=1, shows the shop as a buyer sees it.
 const dashboard = front && Boolean(userInfo?.isAdmin) && params.size === 0;
 const { data, isLoading, isFetching, error } = useGetProductsQuery(
  { keyword, category, pageNumber, ...filters },
  { skip: dashboard }
 );
 const title = category
  ? category
  : keyword
  ? `Results for "${keyword}"`
  : filters.sort || narrowed
  ? "All products"
  : "Latest Products";
 const empty = data?.products.length === 0;
 const basePath = category
  ? `/category/${encodeURIComponent(category)}`
  : keyword
  ? `/search/${encodeURIComponent(keyword)}`
  : "/";

 if (dashboard) return <AdminHome />;

 return (
  <>
   <Meta />
   {front && (
    <>
     <Hero />
     <CategoryRow />
     <Trust />
    </>
   )}
   <section id='products' className='products'>
    {(keyword || category) && (
     <Link to='/' className='back-link'>
      <i className='fas fa-arrow-left'></i> All products
     </Link>
    )}
    <h2 className='section-title'>{title}</h2>
    <ListTools basePath={basePath} />
    {isLoading ? (
     <Loader />
    ) : error ? (
     <Message variant='danger'>{errorMessage(error)}</Message>
    ) : (
     <>
      {empty && narrowed && (
       <Message>
        Nothing matches these filters. <Link to={basePath}>Clear filters</Link>
       </Message>
      )}
      {empty && !narrowed && keyword && <NoMatch keyword={keyword} />}
      {empty && !narrowed && !keyword && <Message>Nothing here yet.</Message>}
      <Row className={`g-3 g-md-4 product-grid${isFetching ? " is-fetching" : ""}`} aria-busy={isFetching}>
       {data.products.map((product) => (
        <Col key={product._id} xs={6} md={4} lg={3}>
         <Product product={product} />
        </Col>
       ))}
       {productRequests && !narrowed && (front || (empty && !keyword)) && (
        <Col xs={6} md={4} lg={3}>
         <RequestTile />
        </Col>
       )}
      </Row>
      <Paginate
       pages={data.pages}
       page={data.page}
       keyword={keyword}
       category={category}
       query={filtersQuery(params)}
      />
     </>
    )}
   </section>
   {front && <HowItWorks />}
  </>
 );
};

export default HomeScreen;

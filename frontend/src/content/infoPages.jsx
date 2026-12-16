import { Link } from "react-router";
import ContactLinks from "../components/ContactLinks";
import { formatPrice, paymentLabel } from "../utils/format";

// The shop's help and policy pages. Each page is plain text built from the
// store's own settings (name, contact, delivery areas, payment methods), so
// changing a setting in Admin > Settings changes the page too.
//
// The shop's own promises. Change a number here and every page that
// mentions it changes with it.
const POLICY = {
 reportProblemHours: 48, // to report a damaged, faulty or wrong item
 returnDays: 7, // to return an unused shop item after a change of mind
 refundDays: 7, // to pay a refund once it is agreed
};

const METHODS = [
 ["mpesa", "M-Pesa"],
 ["paypal", "PayPal"],
 ["manual", "Manual"],
];

const methodNames = (paymentMethods = {}) =>
 METHODS.filter(([key]) => paymentMethods[key]).map(([, m]) => paymentLabel(m));

const name = (s) => s.storeName || "we";
const capName = (s) => s.storeName || "We";

const days = (z) => (z.minDays === z.maxDays ? `${z.minDays}` : `${z.minDays} to ${z.maxDays}`);

export const INFO_PAGES = {
 "how-it-works": {
  title: "How it works",
  description: "How to buy from shops abroad and get it delivered in Kenya.",
  render: (s) => (
   <>
    <p className='lead'>
     {capName(s)} buys from shops abroad for you and delivers to your door, with one price in{" "}
     {s.displayCurrency || "shillings"} that you know before you pay.
    </p>
    <h2>1. Find what you want</h2>
    <p>
     Buy anything listed in our <Link to='/'>shop</Link>.
     {s.productRequests && (
      <>
       {" "}
       Or <Link to='/request'>request a product</Link>: paste the link from the shop abroad, tell us the
       size, colour or anything else you need, and add screenshots of your choices.
      </>
     )}
    </p>
    {s.productRequests && (
     <>
      <h2>2. Get your price</h2>
      <p>
       We check the item and send you one total: the item, shipping to Kenya, customs and our fee. You
       see it under Your requests, and nothing is bought until you accept it and pay.
      </p>
     </>
    )}
    <h2>{s.productRequests ? "3." : "2."} Pay</h2>
    {methodNames(s.paymentMethods).length > 0 ? (
     <>
      <p>Pay in any of these ways:</p>
      <ul>
       {methodNames(s.paymentMethods).map((m) => (
        <li key={m}>{m}</li>
       ))}
      </ul>
     </>
    ) : (
     <p>Pay with one of the ways shown at checkout.</p>
    )}
    <p>For a requested item, we buy it once your payment is confirmed.</p>
    <h2>{s.productRequests ? "4." : "3."} Track it to your door</h2>
    <p>
     Follow each step under <Link to='/profile'>My orders</Link>. See{" "}
     <Link to='/info/delivery'>Delivery</Link> for areas, fees and times.
    </p>
    <p>
     Questions? Reach us <ContactLinks contact={s.contact} />.
    </p>
   </>
  ),
 },

 delivery: {
  title: "Delivery",
  description: "Where we deliver, what it costs and how long it takes.",
  render: (s) => (
   <>
    <p className='lead'>
     {capName(s)} delivers within Kenya. You pick your area at checkout, and the fee is added to your
     order.
    </p>
    {s.deliveryZones?.length > 0 ? (
     <div className='table-responsive'>
      <table className='table info-table'>
       <thead>
        <tr>
         <th>Area</th>
         <th>Fee</th>
         <th>Days</th>
        </tr>
       </thead>
       <tbody>
        {s.deliveryZones.map((z) => (
         <tr key={z.name}>
          <td>{z.name}</td>
          <td>{formatPrice(z.fee, s.displayCurrency)}</td>
          <td>{days(z)}</td>
         </tr>
        ))}
       </tbody>
      </table>
     </div>
    ) : (
     <p>The delivery fee for your address is shown at checkout.</p>
    )}
    <h2>Items in our shop</h2>
    <p>The days above count from when your payment is confirmed.</p>
    {s.productRequests && (
     <>
      <h2>Requested items from abroad</h2>
      <p>
       These first travel from the shop abroad to Kenya and clear customs. We tell you how long that
       usually takes together with your price, and we let you know if anything holds it up.
      </p>
     </>
    )}
    <h2>Receiving your order</h2>
    <p>
     Check the package when it arrives. If anything is damaged or wrong, tell us within {POLICY.reportProblemHours} hours with
     photos, as described in <Link to='/info/returns'>Returns and refunds</Link>.
    </p>
   </>
  ),
 },

 returns: {
  title: "Returns and refunds",
  description: "When you can return an item and how refunds work.",
  render: (s) => (
   <>
    <p className='lead'>
     If something arrives damaged, broken or not what you ordered, {name(s)} will put it right.
    </p>
    <h2>Damaged, faulty or wrong items</h2>
    <p>
     Tell us within {POLICY.reportProblemHours} hours of delivery, with photos of the item and its packaging. We will replace
     it, or refund you in full if we can't.
    </p>
    <h2>Changing your mind</h2>
    <p>
     Items from our shop can be returned within {POLICY.returnDays} days if they are unused and in their original
     packaging. You pay the delivery cost of sending them back.
    </p>
    {s.productRequests && (
     <p>
      Requested items are bought abroad specially for you, so we can't take them back if you change
      your mind. They are covered for damage, faults and wrong items as above.
     </p>
    )}
    <h2>If we can't get your item</h2>
    <p>
     If the shop abroad cancels, runs out or raises its price after you have paid, we ask you first.
     If you don't want to go ahead, we refund you in full.
    </p>
    <h2>How refunds are paid</h2>
    <p>
     Refunds go back the way you paid, usually within {POLICY.refundDays} days of us agreeing them. Fees that your
     payment provider charged you are not ours to refund.
    </p>
    <p>
     To start a return, reach us <ContactLinks contact={s.contact} /> with your order number.
    </p>
   </>
  ),
 },

 terms: {
  title: "Terms of sale",
  description: "The terms that apply when you buy from us.",
  render: (s) => (
   <>
    <p className='lead'>
     {s.businessName
      ? `${capName(s)} is run by ${s.businessName}. These terms apply to every order you place with us.`
      : `These terms apply to every order you place with ${s.storeName || "us"}.`}
    </p>
    <h2>Prices</h2>
    <p>
     Prices are in {s.displayCurrency || "the currency shown"}. Other currencies you switch to while
     browsing are a guide only. A price for a requested item covers the item, shipping to Kenya,
     customs and our fee, and holds for the time we tell you with the price.
    </p>
    <h2>Orders and payment</h2>
    <p>
     An order is confirmed once we have received your payment. We may cancel an order and refund you
     in full if an item turns out to be unavailable or was shown at a wrong price.
    </p>
    <h2>Requested items</h2>
    <p>
     We buy a requested item only after you have accepted its price and paid in full. We buy from the
     shop you linked or a trusted seller of the same item, and we tell you before we change anything
     you asked for.
    </p>
    <h2>Delivery</h2>
    <p>
     Delivery times are estimates. Delays at the shop abroad, in transit or at customs can happen, and
     we keep you updated when they do. See <Link to='/info/delivery'>Delivery</Link>.
    </p>
    <h2>Returns</h2>
    <p>
     See <Link to='/info/returns'>Returns and refunds</Link>. These terms don't take away any rights
     you have under Kenyan consumer law.
    </p>
    <h2>Your account</h2>
    <p>
     Keep your password to yourself. We may close accounts used for fraud or abuse.
    </p>
    <h2>Questions</h2>
    <p>
     Reach us <ContactLinks contact={s.contact} />.
    </p>
   </>
  ),
 },

 privacy: {
  title: "Privacy",
  description: "What we collect about you, why, and your rights.",
  render: (s) => (
   <>
    <p className='lead'>
     We collect only what we need to sell to you and deliver your orders, and we never sell it.
    </p>
    {s.businessName && (
     <>
      <h2>Who we are</h2>
      <p>
       {capName(s)} is run by {s.businessName}, which is responsible for the data you give us here.
      </p>
     </>
    )}
    <h2>What we collect</h2>
    <ul>
     <li>Your name, email address and password (stored scrambled, never readable).</li>
     <li>Your phone number and delivery address.</li>
     <li>Your orders, payments and their status.</li>
     {s.productRequests && (
      <li>Product links, notes and screenshots you send with a request. Only you and our team can see them.</li>
     )}
    </ul>
    <h2>Why</h2>
    <p>
     To take and deliver your orders, take payment, answer your questions and send you updates about
     your orders. We don't send marketing messages unless you ask for them.
    </p>
    <h2>Who we share it with</h2>
    <ul>
     <li>Payment providers, such as Safaricom for M-Pesa and PayPal, to take your payment.</li>
     <li>Our delivery partners, who need your name, phone number and address.</li>
     <li>The services that host this site and send our emails.</li>
    </ul>
    <p>We share only what each one needs, and nothing else.</p>
    <h2>Your browser</h2>
    <p>
     We use one cookie to keep you signed in, for up to 30 days. Your browser also keeps your cart and
     delivery details on your device until you place an order. We don't use advertising or tracking
     cookies.
    </p>
    <h2>Your rights</h2>
    <p>
     Under Kenya's Data Protection Act, 2019, you can ask to see the data we hold about you, correct
     it, or have it deleted. We keep order records only as long as the law requires for accounts and
     tax.
    </p>
    <p>
     To ask, reach us <ContactLinks contact={s.contact} />.
    </p>
   </>
  ),
 },
};

export const INFO_LINKS = [
 ["how-it-works", "How it works"],
 ["delivery", "Delivery"],
 ["returns", "Returns and refunds"],
 ["terms", "Terms of sale"],
 ["privacy", "Privacy"],
];

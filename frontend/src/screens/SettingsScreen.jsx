import { useState } from "react";
import { Form, Button, Row, Col } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import { useGetAdminSettingsQuery, useUpdateSettingsMutation } from "../slices/settingsApi";
import { useUploadProductImageMutation } from "../slices/productsApi";
import { errorMessage } from "../utils/format";

// Roughly how many of each currency make 1 US dollar, to catch a rate typed
// for the wrong currency (e.g. the dirham's 3.6725 on a shilling shop).
const USD_RANGES = {
 KES: [90, 200], UGX: [2500, 5000], TZS: [1800, 3500], RWF: [900, 2000], NGN: [600, 2500],
 AED: [3.6, 3.75], SAR: [3.7, 3.8], QAR: [3.6, 3.7], EUR: [0.7, 1.2], GBP: [0.6, 1],
 INR: [70, 110], ZAR: [12, 25], USD: [1, 1],
};

const rateLooksOff = (display, charge, rate) => {
 const r = Number(rate);
 if (charge !== "USD" || !USD_RANGES[display] || !(r > 0)) return null;
 const [lo, hi] = USD_RANGES[display];
 return r < lo || r > hi ? `1 USD is usually between ${lo} and ${hi} ${display}. Check this rate before you save.` : null;
};

const Text = ({ id, label, value, onChange, hint, type = "text", ...rest }) => (
 <Form.Group controlId={id} className='mb-2'>
  <Form.Label>{label}</Form.Label>
  <Form.Control type={type} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
  {hint && <Form.Text muted>{hint}</Form.Text>}
 </Form.Group>
);

const Colour = ({ id, label, value, onChange }) => (
 <Form.Group controlId={id} className='mb-2'>
  <Form.Label>{label}</Form.Label>
  <div className='d-flex gap-2 align-items-center'>
   <Form.Control
    type='color'
    value={value || "#000000"}
    onChange={(e) => onChange(e.target.value)}
    style={{ width: "4rem" }}
    aria-label={`${label} picker`}
   />
   <Form.Control value={value} placeholder='theme default' onChange={(e) => onChange(e.target.value)} />
  </div>
 </Form.Group>
);

const CONTACTS = [
 ["whatsapp", "WhatsApp number", "With country code, e.g. 254712345678"],
 ["email", "Email", ""],
 ["instagram", "Instagram link", "https://..."],
 ["facebook", "Facebook link", "https://..."],
 ["tiktok", "TikTok link", "https://..."],
 ["website", "Website link", "https://..."],
];

const SettingsForm = ({ settings }) => {
 const [s, setS] = useState(settings);
 const [origins, setOrigins] = useState(settings.allowedOrigins.join("\n"));
 const [others, setOthers] = useState(
  (settings.viewCurrencies ?? []).map((v) => `${v.code} ${v.rate}`).join("\n")
 );
 const [zones, setZones] = useState(
  (settings.deliveryZones ?? [])
   .map((z) => `${z.name}, ${z.fee}, ${z.minDays === z.maxDays ? z.minDays : `${z.minDays}-${z.maxDays}`}`)
   .join("\n")
 );
 const [updateSettings, { isLoading, error, isSuccess }] = useUpdateSettingsMutation();
 const [uploadImage, { isLoading: uploading, error: uploadError }] = useUploadProductImageMutation();

 const set = (key) => (value) => setS((prev) => ({ ...prev, [key]: value }));
 const setIn = (group, key) => (value) =>
  setS((prev) => ({ ...prev, [group]: { ...prev[group], [key]: value } }));

 const uploadLogo = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const formData = new FormData();
  formData.append("image", file);
  try {
   set("logoUrl")(await uploadImage(formData).unwrap());
  } catch {
   // shown below
  }
 };

 const submitHandler = (e) => {
  e.preventDefault();
  updateSettings({
   ...s,
   exchangeRate: s.exchangeRate === "" || s.exchangeRate == null ? null : Number(s.exchangeRate),
   // "USD 129.5" per line (also "USD=129.5" or "USD:129.5").
   viewCurrencies: others
    .split(/\n|,/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
     const [code, rate] = line.split(/[\s=:]+/);
     return { code: (code ?? "").toUpperCase(), rate: Number(rate) };
    }),
   // "Nairobi, 200, 1-2" per line.
   deliveryZones: zones
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
     const [name = "", fee = "", days = ""] = line.split(",").map((x) => x.trim());
     const [minDays, maxDays = minDays] = days.split("-").map((x) => Number(x.trim()));
     return { name, fee: fee === "" ? NaN : Number(fee), minDays, maxDays };
    }),
   requestPricing: {
    perKg: Number(s.requestPricing?.perKg ?? 0),
    minFee: Number(s.requestPricing?.minFee ?? 0),
    markupPercent: Number(s.requestPricing?.markupPercent ?? 0),
    usdRate:
     s.requestPricing?.usdRate === "" || s.requestPricing?.usdRate == null ? null : Number(s.requestPricing.usdRate),
   },
   taxRate: Number(s.taxRate),
   shippingPrice: Number(s.shippingPrice),
   freeShippingThreshold: Number(s.freeShippingThreshold),
   allowedOrigins: origins
    .split(/[\s,]+/)
    .map((o) => o.trim())
    .filter(Boolean),
  });
 };

 return (
  <Form onSubmit={submitHandler}>
   <Row>
    <Col md={6}>
     <h2>Store</h2>
     <Text id='storeName' label='Store name' value={s.storeName} onChange={set("storeName")} required />
     <Text id='tagline' label='Tagline' value={s.tagline} onChange={set("tagline")} hint='Used as the page description.' />
     <Text
      id='businessName'
      label='Run by (registered business)'
      value={s.businessName ?? ""}
      onChange={set("businessName")}
      placeholder='Offeet Innovations'
      maxLength={100}
      hint='Optional. Named on the Terms and Privacy pages as who runs the shop.'
     />
     <Text
      id='heroTitle'
      label='Home headline'
      value={s.hero?.title ?? ""}
      onChange={setIn("hero", "title")}
      placeholder='Shop the world.'
      maxLength={80}
     />
     <Text
      id='heroHighlight'
      label='Headline second line'
      value={s.hero?.highlight ?? ""}
      onChange={setIn("hero", "highlight")}
      placeholder='Delivered to your door.'
      maxLength={80}
      hint='Shown in the accent colour.'
     />
     <Text
      id='heroText'
      label='Headline text'
      value={s.hero?.text ?? ""}
      onChange={setIn("hero", "text")}
      as='textarea'
      rows={2}
      maxLength={300}
      hint='Leave these empty to use the wording shown in grey.'
     />
     <Text
      id='logoUrl'
      label='Logo'
      value={s.logoUrl}
      onChange={set("logoUrl")}
      hint='Leave empty to show the store name instead.'
     />
     <Form.Group controlId='logoFile' className='mb-2'>
      <Form.Label className='visually-hidden'>Upload logo</Form.Label>
      <Form.Control type='file' accept='image/jpeg,image/png,image/webp' onChange={uploadLogo} />
      {uploading && <Loader />}
      {uploadError && <Message variant='danger'>{errorMessage(uploadError)}</Message>}
     </Form.Group>
     <Colour id='primaryColor' label='Button colour' value={s.colors.primary} onChange={setIn("colors", "primary")} />
     <Colour id='navbarColor' label='Navbar colour' value={s.colors.navbar} onChange={setIn("colors", "navbar")} />

     <h2>Contact links</h2>
     {CONTACTS.map(([key, label, hint]) => (
      <Text
       key={key}
       id={`contact-${key}`}
       label={label}
       value={s.contact[key]}
       onChange={setIn("contact", key)}
       hint={hint}
      />
     ))}
    </Col>
    <Col md={6}>
     <h2>Money</h2>
     <Text
      id='displayCurrency'
      label='Prices shown in'
      value={s.displayCurrency}
      onChange={(v) => set("displayCurrency")(v.toUpperCase())}
      maxLength={3}
      hint='3-letter code, e.g. AED. Product prices are entered in this currency.'
     />
     <Text
      id='chargeCurrency'
      label='PayPal charges in'
      value={s.chargeCurrency}
      onChange={(v) => set("chargeCurrency")(v.toUpperCase())}
      maxLength={3}
      hint='A currency PayPal accepts, e.g. USD.'
     />
     <Text
      id='exchangeRate'
      label={`Exchange rate (${s.displayCurrency || "display"} per 1 ${s.chargeCurrency || "charge"})`}
      type='number'
      step='any'
      value={s.exchangeRate ?? ""}
      onChange={set("exchangeRate")}
      hint='Only needed for PayPal. Fixed rate, e.g. 129.5 KES per USD. Must be 1 if both currencies are the same.'
     />
     {Number(s.exchangeRate) > 0 && s.displayCurrency && s.chargeCurrency && (
      <Form.Text className='d-block mb-2' data-testid='rate-preview'>
       A {s.displayCurrency} 1000 order asks PayPal for {s.chargeCurrency}{" "}
       {(Math.ceil((1000 / Number(s.exchangeRate)) * 100) / 100).toFixed(2)}.
      </Form.Text>
     )}
     {rateLooksOff(s.displayCurrency, s.chargeCurrency, s.exchangeRate) && (
      <Message variant='warning'>{rateLooksOff(s.displayCurrency, s.chargeCurrency, s.exchangeRate)}</Message>
     )}
     <Form.Group controlId='viewCurrencies' className='mb-2'>
      <Form.Label>Other currencies buyers can view prices in</Form.Label>
      <Form.Control
       as='textarea'
       rows={2}
       value={others}
       placeholder={'USD 129.5\nAED 35.25'}
       onChange={(e) => setOthers(e.target.value)}
      />
      <Form.Text muted>
       One per line: code and how many {s.displayCurrency || "display"} make 1 of it. Shown as
       approximate while browsing; checkout stays in {s.displayCurrency || "the display currency"}.
      </Form.Text>
     </Form.Group>
     <Text
      id='taxRate'
      label='Tax rate'
      type='number'
      step='any'
      value={s.taxRate}
      onChange={set("taxRate")}
      hint='0.05 = 5%.'
     />
     <Text id='shippingPrice' label='Shipping price' type='number' step='any' value={s.shippingPrice} onChange={set("shippingPrice")} hint='Physical items only.' />
     <Text
      id='freeShippingThreshold'
      label='Free shipping from'
      type='number'
      step='any'
      value={s.freeShippingThreshold}
      onChange={set("freeShippingThreshold")}
      hint='Items total at which shipping is free; 0 = never free.'
     />
     <Form.Group controlId='deliveryZones' className='mb-2'>
      <Form.Label>Delivery areas</Form.Label>
      <Form.Control
       as='textarea'
       rows={4}
       placeholder={'Nairobi, 200, 1-2\nMombasa, 450, 2-4'}
       value={zones}
       onChange={(e) => setZones(e.target.value)}
      />
      <Form.Text muted>
       One per line: area, fee, days (e.g. 1-2). With any set, buyers pick their area at checkout and pay its fee
       instead of the shipping price above.
      </Form.Text>
     </Form.Group>

     <h2>Payments</h2>
     <Form.Check
      id='pay-mpesa'
      type='switch'
      label='M-Pesa'
      checked={s.paymentMethods.mpesa ?? false}
      onChange={(e) => setIn("paymentMethods", "mpesa")(e.target.checked)}
     />
     {s.paymentMethods.mpesa && !settings.mpesaConfigured && (
      <Form.Text muted className='d-block mb-2'>
       Buyers won't see M-Pesa until the server has its keys (the MPESA_ values in .env).
      </Form.Text>
     )}
     <Form.Check
      id='pay-paypal'
      type='switch'
      label='PayPal or card'
      checked={s.paymentMethods.paypal}
      onChange={(e) => setIn("paymentMethods", "paypal")(e.target.checked)}
     />
     {s.paymentMethods.paypal && !settings.paypalConfigured && (
      <Form.Text muted className='d-block mb-2' data-testid='paypal-keys-missing'>
       Buyers won't see PayPal or card until the server has its keys (PAYPAL_CLIENT_ID and
       PAYPAL_CLIENT_SECRET in .env) and an exchange rate is set.
      </Form.Text>
     )}
     <Form.Check
      id='pay-manual'
      type='switch'
      label='WhatsApp or bank transfer'
      checked={s.paymentMethods.manual}
      onChange={(e) => setIn("paymentMethods", "manual")(e.target.checked)}
     />
     <h2 className='mt-3'>Requests</h2>
     <Form.Check
      id='product-requests'
      type='switch'
      label='Buyers can ask for products from abroad'
      checked={s.productRequests ?? true}
      onChange={(e) => set("productRequests")(e.target.checked)}
     />
     <Form.Text muted className='d-block mb-2'>
      They paste a link, you reply with an all-in price, and they pay for it like any order.
     </Form.Text>
     <p className='mb-2' data-testid='scout-status'>
      {settings.scoutConfigured
       ? `${settings.scoutName} gets each new request as soon as it arrives and drafts a price with the rules below. You check it and press Send price.`
       : `${settings.scoutName || "Millie"} is off. To have her draft prices, set SCOUT_WEBHOOK_URL, SCOUT_WEBHOOK_SECRET and SCOUT_API_KEY on the server (.env).`}
     </p>
     <Row>
      <Col sm={6}>
       <Text
        id='requestPerKg'
        label={`Delivery per kg (${s.displayCurrency})`}
        type='number'
        step='any'
        min='0'
        value={s.requestPricing?.perKg ?? 0}
        onChange={setIn("requestPricing", "perKg")}
       />
      </Col>
      <Col sm={6}>
       <Text
        id='requestMinFee'
        label={`Minimum delivery (${s.displayCurrency})`}
        type='number'
        step='any'
        min='0'
        value={s.requestPricing?.minFee ?? 0}
        onChange={setIn("requestPricing", "minFee")}
       />
      </Col>
      <Col sm={6}>
       <Text
        id='requestMarkup'
        label='Markup on the item (%)'
        type='number'
        step='any'
        min='0'
        value={s.requestPricing?.markupPercent ?? 0}
        onChange={setIn("requestPricing", "markupPercent")}
       />
      </Col>
      <Col sm={6}>
       <Text
        id='requestUsdRate'
        label={`${s.displayCurrency} per 1 USD`}
        type='number'
        step='any'
        min='0'
        value={s.requestPricing?.usdRate ?? ""}
        onChange={setIn("requestPricing", "usdRate")}
        hint='For prices found in dollars.'
       />
      </Col>
     </Row>
     <Form.Text muted className='d-block mb-2'>
      Draft = item price × rate + markup, rounded up; delivery = weight × quantity × rate per kg, at least the minimum.
     </Form.Text>
     <Form.Group controlId='manualPaymentInstructions' className='my-2'>
      <Form.Label>Instructions for WhatsApp or bank transfer</Form.Label>
      <Form.Control
       as='textarea'
       rows={4}
       value={s.manualPaymentInstructions}
       onChange={(e) => set("manualPaymentInstructions")(e.target.value)}
      />
     </Form.Group>
     <Form.Group controlId='serviceFollowUp' className='mb-2'>
      <Form.Label>After a service is paid, tell the buyer</Form.Label>
      <Form.Control
       as='textarea'
       rows={2}
       value={s.serviceFollowUp}
       onChange={(e) => set("serviceFollowUp")(e.target.value)}
      />
     </Form.Group>

     <h2 className='mt-3'>Emails to buyers</h2>
     <p className='mb-3' data-testid='email-status'>
      {settings.emailConfigured
       ? "On. Buyers get an email when they order, when they pay, at each delivery step, and when you price or decline a request. Replies go to your contact email."
       : "Off. To send buyers emails about their orders, add an email provider's key and your sender address on the server (the EMAIL_ values in .env)."}
     </p>

     <h2>Security</h2>
     <Form.Group controlId='allowedOrigins' className='mb-2'>
      <Form.Label>Allowed origins</Form.Label>
      <Form.Control as='textarea' rows={3} value={origins} onChange={(e) => setOrigins(e.target.value)} />
      <Form.Text muted>
       One per line, e.g. https://shop.example.com. Changes from any other site are refused. Must include
       this site ({window.location.origin}).
      </Form.Text>
     </Form.Group>
    </Col>
   </Row>
   {error && <Message variant='danger'>{errorMessage(error)}</Message>}
   {isSuccess && <Message variant='success'>Settings saved</Message>}
   <Button type='submit' className='my-2' disabled={isLoading || uploading}>
    Save Settings
   </Button>
  </Form>
 );
};

const SettingsScreen = () => {
 const { data, isLoading, error } = useGetAdminSettingsQuery();
 return (
  <>
   <Meta title='Admin: Settings' />
   <h1>Settings</h1>
   {isLoading ? (
    <Loader />
   ) : error ? (
    <Message variant='danger'>{errorMessage(error)}</Message>
   ) : (
    <SettingsForm key={data.storeName} settings={data} />
   )}
  </>
 );
};

export default SettingsScreen;

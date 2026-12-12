// Demo catalogue for client demos: every product is marked isDemo and named
// "[Demo] ...", and `npm run seed:demo` replaces the whole set on each run.
// Prices are in the display currency (AED by default).
export const DEMO_FILE = {
 storedName: "file-1-000000000000.txt",
 originalName: "demo-download.txt",
 content:
  "This is a demo download.\n\nIn a real store this would be the file the customer bought: a PDF, a template, a course, a font...\n",
};

const products = [
 {
  name: "[Demo] Airpods Wireless Bluetooth Headphones",
  image: "/images/airpods.jpg",
  description:
   "Bluetooth technology lets you connect it with compatible devices wirelessly High-quality AAC audio offers immersive listening experience Built-in microphone allows you to take calls while working",
  brand: "Apple",
  category: "Electronics",
  price: 329,
  countInStock: 10,
  rating: 4.5,
  numReviews: 4,
 },
 {
  name: "[Demo] iPhone 11 Pro 256GB Memory",
  image: "/images/phone.jpg",
  description:
   "Introducing the iPhone 11 Pro. A transformative triple-camera system that adds tons of capability without complexity. An unprecedented leap in battery life",
  brand: "Apple",
  category: "Electronics",
  price: 2199,
  countInStock: 7,
  rating: 4.0,
  numReviews: 4,
 },
 {
  name: "[Demo] Cannon EOS 80D DSLR Camera",
  image: "/images/camera.jpg",
  description:
   "Characterized by versatile imaging specs, the Canon EOS 80D further clarifies itself using a pair of robust focusing systems and an intuitive design",
  brand: "Cannon",
  category: "Electronics",
  price: 3399,
  countInStock: 5,
  rating: 3,
  numReviews: 12,
 },
 {
  name: "[Demo] Sony Playstation 4 Pro White Version",
  image: "/images/playstation.jpg",
  description:
   "The ultimate home entertainment center starts with PlayStation. Whether you are into gaming, HD movies, television, music",
  brand: "Sony",
  category: "Electronics",
  price: 1469,
  countInStock: 11,
  rating: 5,
  numReviews: 8,
 },
 {
  name: "[Demo] Logitech G-Series Gaming Mouse",
  image: "/images/mouse.jpg",
  description:
   "Get a better handle on your games with this Logitech LIGHTSYNC gaming mouse. The six programmable buttons allow customization for a smooth playing experience",
  brand: "Logitech",
  category: "Electronics",
  price: 185,
  countInStock: 0,
  rating: 2.5,
  numReviews: 10,
 },
 {
  name: "[Demo] Amazon Echo Dot 3rd Generation",
  image: "/images/alexa.jpg",
  description:
   "Meet Echo Dot - Our most popular smart speaker with a fabric design. It is our most compact smart speaker that fits perfectly into small space",
  brand: "Amazon",
  category: "Electronics",
  price: 109,
  countInStock: 0,
  rating: 4,
  numReviews: 5,
 },

 {
  name: "[Demo] Printable Planner (download)",
  image: "/images/sample.jpg",
  description:
   "A digital product: after payment the buyer gets a short-lived download link on their order page.",
  brand: "Demo Studio",
  category: "Downloads",
  price: 35,
  countInStock: 0,
  rating: 0,
  numReviews: 0,
  type: "digital",
 },
 {
  name: "[Demo] Logo Design (service)",
  image: "/images/sample.jpg",
  description:
   "A service: nothing ships. After payment the order page says how and when the shop will be in touch.",
  brand: "Demo Studio",
  category: "Services",
  price: 299,
  countInStock: 0,
  rating: 0,
  numReviews: 0,
  type: "service",
  serviceNote: "We will message you on WhatsApp within one working day to talk about your logo.",
 },
 {
  name: "[Demo] Handmade Bracelet (sold on Etsy)",
  image: "/images/sample.jpg",
  description: "An external product: no cart here, just a button to the shop that sells it.",
  brand: "Demo Studio",
  category: "Accessories",
  price: 120,
  countInStock: 0,
  rating: 0,
  numReviews: 0,
  type: "external",
  externalUrl: "https://www.etsy.com/",
  externalLabel: "Etsy",
 },
];

export default products.map((p) => ({ type: "physical", ...p, isDemo: true, isPublished: true }));

// Offeet's own services, seeded as unpublished drafts (npm run seed:offeet).
// Prices in AED. Edit the wording and image, then publish from the admin.
const offeet = [
 {
  name: "Portfolio Website",
  price: 99,
  category: "Websites",
  description:
   "A one-page portfolio website to show your work, with your contact links and WhatsApp button.",
 },
 {
  name: "Business Website",
  price: 249,
  category: "Websites",
  description:
   "A multi-page website for your business: services, about, gallery and contact, ready for mobile.",
 },
 {
  name: "Google Maps Listing",
  price: 199,
  category: "Marketing",
  description:
   "We set up or fix your Google Business Profile so customers find you on Google Maps and Search.",
 },
 {
  name: "WhatsApp Automation",
  price: 399,
  category: "Automation",
  description:
   "Automatic WhatsApp replies, a catalogue and quick answers, so customers get help even when you are busy.",
 },
 {
  name: "YouTube Thumbnail",
  price: 25,
  category: "Design",
  description: "A custom, eye-catching thumbnail for one YouTube video.",
 },
];

export default offeet.map((p) => ({
 ...p,
 brand: "Offeet",
 image: "/images/sample.jpg",
 countInStock: 0,
 type: "service",
 isPublished: false,
 isDemo: false,
}));

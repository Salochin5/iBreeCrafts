import { whatsappLink } from "../utils/format";

/** How to reach the shop, from its contact settings. */
const ContactLinks = ({ contact = {} }) => {
 if (!contact.whatsapp && !contact.email) return "through the contact links at the bottom of this page";
 return (
  <>
   {contact.whatsapp && (
    <a href={whatsappLink(contact.whatsapp)} target='_blank' rel='noopener noreferrer'>
     on WhatsApp
    </a>
   )}
   {contact.whatsapp && contact.email && " or "}
   {contact.email && <a href={`mailto:${contact.email}`}>by email at {contact.email}</a>}
  </>
 );
};

export default ContactLinks;

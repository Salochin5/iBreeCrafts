import { Link } from "react-router";
import { Container } from "react-bootstrap";
import BrandName from "./BrandName";
import useStore from "../hooks/useStore";
import { whatsappLink } from "../utils/format";
import { INFO_LINKS } from "../content/infoPages";

const LINKS = [
 ["whatsapp", "fab fa-whatsapp", "WhatsApp"],
 ["email", "fas fa-envelope", "Email"],
 ["instagram", "fab fa-instagram", "Instagram"],
 ["facebook", "fab fa-facebook", "Facebook"],
 ["tiktok", "fab fa-tiktok", "TikTok"],
 ["website", "fas fa-globe", "Website"],
];

const href = (key, value) =>
 key === "whatsapp" ? whatsappLink(value) : key === "email" ? `mailto:${value}` : value;

const Footer = () => {
 const { storeName, logoUrl, tagline, contact, productRequests } = useStore();
 const links = LINKS.filter(([key]) => contact?.[key]);
 return (
  <footer className='site-footer'>
   <Container>
    <div className='footer-top'>
     <div className='footer-about'>
      <BrandName storeName={storeName} logoUrl={logoUrl} />
      {tagline && <p>{tagline}</p>}
      {links.length > 0 && (
       <div className='footer-links'>
        {links.map(([key, icon, label]) => (
         <a
          key={key}
          href={href(key, contact[key])}
          aria-label={label}
          target={key === "email" ? undefined : "_blank"}
          rel='noopener noreferrer'
         >
          <i className={icon}></i>
         </a>
        ))}
       </div>
      )}
     </div>
     <div className='footer-cols'>
      <div>
       <h4>Shop</h4>
       <Link to='/'>Latest products</Link>
       {productRequests && <Link to='/request'>Request a product</Link>}
       <Link to='/cart'>Cart</Link>
      </div>
      <div>
       <h4>Account</h4>
       <Link to='/profile'>My orders</Link>
       <Link to='/login'>Log in</Link>
       {contact?.whatsapp && (
        <a href={whatsappLink(contact.whatsapp)} target='_blank' rel='noopener noreferrer'>
         WhatsApp us
        </a>
       )}
      </div>
      <div>
       <h4>Help</h4>
       {INFO_LINKS.map(([slug, label]) => (
        <Link key={slug} to={`/info/${slug}`}>
         {label}
        </Link>
       ))}
      </div>
     </div>
    </div>
    <div className='footer-copy'>
     Copyright &copy; {new Date().getFullYear()} {storeName}
    </div>
   </Container>
  </footer>
 );
};

export default Footer;

import { Container, Row, Col } from "react-bootstrap";
import useStore from "../hooks/useStore";
import { whatsappLink } from "../utils/format";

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
 const { storeName, contact } = useStore();
 const links = LINKS.filter(([key]) => contact?.[key]);
 return (
  <footer>
   <Container>
    {links.length > 0 && (
     <Row>
      <Col className='text-center pt-3 footer-links'>
       {links.map(([key, icon, label]) => (
        <a
         key={key}
         href={href(key, contact[key])}
         className='mx-2'
         aria-label={label}
         target={key === "email" ? undefined : "_blank"}
         rel='noopener noreferrer'
        >
         <i className={icon}></i>
        </a>
       ))}
      </Col>
     </Row>
    )}
    <Row>
     <Col className='text-center py-3'>
      Copyright &copy; {new Date().getFullYear()} {storeName}
     </Col>
    </Row>
   </Container>
  </footer>
 );
};

export default Footer;

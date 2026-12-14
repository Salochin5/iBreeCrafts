// The store's name with its last word in the accent colour, and a small mark
// made of its initials. A logo from settings replaces both.
const initials = (name) =>
 name
  .split(/\s+/)
  .filter(Boolean)
  .map((w) => w[0])
  .join("")
  .slice(0, 3)
  .toUpperCase();

const BrandName = ({ storeName, logoUrl }) => {
 if (logoUrl) return <img src={logoUrl} alt={storeName} className='logo' />;
 const words = storeName.trim().split(/\s+/).filter(Boolean);
 if (words.length === 0) return null;
 const last = words.pop();
 return (
  <span className='brand'>
   <span className='brand-mark' aria-hidden='true'>
    {initials(storeName)}
   </span>
   <span className='brand-name'>
    {words.length > 0 && `${words.join(" ")} `}
    <b>{last}</b>
   </span>
  </span>
 );
};

export default BrandName;

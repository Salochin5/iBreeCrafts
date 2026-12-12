const starClass = (value, n) =>
 value >= n ? "fas fa-star" : value >= n - 0.5 ? "fas fa-star-half-alt" : "far fa-star";

const Rating = ({ value, text, color = "#e69500" }) => {
 return (
  <div className='rating'>
   {[1, 2, 3, 4, 5].map((n) => (
    <span key={n}>
     <i style={{ color }} className={starClass(value, n)}></i>
    </span>
   ))}
   <span>{text && text}</span>
  </div>
 );
};

export default Rating;

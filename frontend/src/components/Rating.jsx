const starClass = (value, n) =>
 value >= n ? "fas fa-star" : value >= n - 0.5 ? "fas fa-star-half-alt" : "far fa-star";

// Stars in the theme's star colour; `color` overrides it.
const Rating = ({ value, text, color }) => {
 return (
  <div className='rating' aria-label={`Rated ${Number(value || 0).toFixed(1)} out of 5`}>
   <span className='stars' aria-hidden='true'>
    {[1, 2, 3, 4, 5].map((n) => (
     <i key={n} style={color ? { color } : undefined} className={starClass(value, n)}></i>
    ))}
   </span>
   {text && <span className='rating-text'>{text}</span>}
  </div>
 );
};

export default Rating;

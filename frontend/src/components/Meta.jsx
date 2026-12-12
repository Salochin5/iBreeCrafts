// React 19 moves <title> and <meta> rendered anywhere into <head>.
const Meta = ({
 title = "Welcome to iBreeCrafts",
 description = "Style Every Moves",
 keywords = "styled beadworks, crafted artworks, cheap cosmetics",
}) => {
 return (
  <>
   <title>{title}</title>
   <meta name='description' content={description} />
   <meta name='keywords' content={keywords} />
  </>
 );
};

export default Meta;

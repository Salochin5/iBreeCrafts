import { Link } from "react-router";
import { Carousel, Image } from "react-bootstrap";
import Loader from "./Loader";
import Message from "./Message";
import Rating from "./Rating";
import { useGetTopProductsQuery } from "../slices/productsApi";
import { errorMessage, formatPrice } from "../utils/format";
import useStore from "../hooks/useStore";

const ProductCarousel = () => {
 const { data: products, isLoading, error } = useGetTopProductsQuery();
 const { displayCurrency } = useStore();

 return isLoading ? (
  <Loader />
 ) : error ? (
  <Message variant='danger'>{errorMessage(error)}</Message>
 ) : (
  <Carousel pause='hover' className='bg-dark'>
   {products.map((product) => (
    <Carousel.Item key={product._id}>
     <Link to={`/product/${product._id}`}>
      <Image
       src={product.image}
       alt={product.name}
       className='container-fluid'
       rounded
      />
      <Carousel.Caption className='carousel-caption'>
       <h2>{product.name}</h2>
       <Rating value={product.rating} text={`${product.numReviews} reviews`} />
       <h2>({formatPrice(product.price, displayCurrency)})</h2>
      </Carousel.Caption>
     </Link>
    </Carousel.Item>
   ))}
  </Carousel>
 );
};

export default ProductCarousel;

import { Link } from "react-router";
import { Card } from "react-bootstrap";
import Rating from "./Rating";
import useStore from "../hooks/useStore";
import { formatPrice } from "../utils/format";

const Product = ({ product }) => {
 const { displayCurrency } = useStore();
 return (
  <Card className='my-3 p-3 rounded'>
   <Link to={`/product/${product._id}`}>
    <Card.Img src={product.image} variant='top' alt={product.name} />
   </Link>

   <Card.Body>
    <Link to={`/product/${product._id}`}>
     <Card.Title as='div'>
      <strong>{product.name}</strong>
     </Card.Title>
    </Link>

    <Card.Text as='div'>
     <Rating value={product.rating} text={`${product.numReviews} reviews`} />
    </Card.Text>

    <Card.Text as='h3'>{formatPrice(product.price, displayCurrency)}</Card.Text>
   </Card.Body>
  </Card>
 );
};

export default Product;

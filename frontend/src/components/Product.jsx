import { Link } from "react-router";
import { Card } from "react-bootstrap";
import Rating from "./Rating";
import useMoney from "../hooks/useMoney";

// A small label on the picture, when there's something worth saying.
const tagFor = (product) => {
 const type = product.type ?? "physical";
 if (type === "physical" && product.countInStock <= 0) return ["Sold out", "tag-muted"];
 if (type === "digital") return ["Download", ""];
 if (type === "service") return ["Service", ""];
 if (type === "external") return ["Partner shop", ""];
 return null;
};

const Product = ({ product }) => {
 const { browsePrice } = useMoney();
 const to = `/product/${product._id}`;
 const type = product.type ?? "physical";
 const canAdd = type !== "external" && (type !== "physical" || product.countInStock > 0);
 const tag = tagFor(product);
 return (
  <Card className='product-card h-100'>
   <Link to={to} className='pic'>
    {tag && <span className={`tag ${tag[1]}`}>{tag[0]}</span>}
    <Card.Img src={product.image} alt={product.name} loading='lazy' />
   </Link>

   <Card.Body>
    {product.brand && <div className='src'>{product.brand}</div>}
    <Link to={to} className='stretched-name'>
     <Card.Title as='div'>{product.name}</Card.Title>
    </Link>
    <Rating value={product.rating} text={`(${product.numReviews})`} />
    <div className='card-foot'>
     <div className='price'>{browsePrice(product.price)}</div>
     {canAdd && (
      <Link to={`/cart/${product._id}?qty=1`} className='add-btn' aria-label={`Add ${product.name} to cart`}>
       <i className='fas fa-plus'></i>
      </Link>
     )}
    </div>
   </Card.Body>
  </Card>
 );
};

export default Product;

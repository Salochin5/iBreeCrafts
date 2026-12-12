import { Link } from "react-router";
import { Row, Col, ListGroup, Image } from "react-bootstrap";
import { formatPrice } from "../utils/format";

// Amounts here are always the server's (quote or stored order): display only.
export const SummaryRow = ({ label, value, testId }) => (
 <ListGroup.Item>
  <Row>
   <Col>{label}</Col>
   <Col data-testid={testId}>{formatPrice(value)}</Col>
  </Row>
 </ListGroup.Item>
);

export const OrderLines = ({ lines }) => (
 <ListGroup variant='flush'>
  {lines.map((item) => (
   <ListGroup.Item key={item.product}>
    <Row>
     <Col md={1}>
      <Image src={item.image} alt={item.name} fluid rounded />
     </Col>
     <Col>
      <Link to={`/product/${item.product}`}>{item.name}</Link>
     </Col>
     <Col md={4}>
      {item.qty} X {formatPrice(item.price)} = {formatPrice(item.lineTotal)}
     </Col>
    </Row>
   </ListGroup.Item>
  ))}
 </ListGroup>
);

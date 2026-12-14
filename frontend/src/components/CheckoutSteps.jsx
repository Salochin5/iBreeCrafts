import { Nav } from "react-bootstrap";
import { Link } from "react-router";

const Step = ({ enabled, to, children }) => (
 <Nav.Item>
  {enabled ? (
   <Nav.Link as={Link} to={to}>
    {children}
   </Nav.Link>
  ) : (
   <Nav.Link disabled>{children}</Nav.Link>
  )}
 </Nav.Item>
);

const CheckoutSteps = ({ step1, step2, step3, step4 }) => {
 return (
  <Nav className='checkout-steps justify-content-center'>
   <Step enabled={step1} to='/login'>
    Sign In
   </Step>
   <Step enabled={step2} to='/shipping'>
    Details
   </Step>
   <Step enabled={step3} to='/payment'>
    Payment
   </Step>
   <Step enabled={step4} to='/placeorder'>
    Place Order
   </Step>
  </Nav>
 );
};

export default CheckoutSteps;

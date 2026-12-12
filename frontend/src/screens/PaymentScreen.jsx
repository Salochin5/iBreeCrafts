import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { Form, Button, Col } from "react-bootstrap";
import { useDispatch, useSelector } from "react-redux";
import FormContainer from "../components/FormContainer";
import CheckoutSteps from "../components/CheckoutSteps";
import Meta from "../components/Meta";
import { savePaymentMethod } from "../slices/cartSlice";

const PaymentScreen = () => {
 const { shippingAddress } = useSelector((state) => state.cart);
 const [paymentMethod, setPaymentMethod] = useState("PayPal");

 const dispatch = useDispatch();
 const navigate = useNavigate();

 if (!shippingAddress?.address) return <Navigate to='/shipping' replace />;

 const submitHandler = (e) => {
  e.preventDefault();
  dispatch(savePaymentMethod(paymentMethod));
  navigate("/placeorder");
 };

 return (
  <FormContainer>
   <Meta title='Payment | iBreeCrafts' />
   <CheckoutSteps step1 step2 step3 />
   <h1>Payment Method</h1>
   <Form onSubmit={submitHandler}>
    <Form.Group>
     <Form.Label as='legend'>Select Method</Form.Label>
     <Col>
      <Form.Check
       type='radio'
       label='PayPal or Credit Card'
       id='PayPal'
       name='paymentMethod'
       value='PayPal'
       checked={paymentMethod === "PayPal"}
       onChange={(e) => setPaymentMethod(e.target.value)}
      ></Form.Check>
     </Col>
    </Form.Group>

    <Button type='submit' variant='primary' className='my-2'>
     Continue
    </Button>
   </Form>
  </FormContainer>
 );
};

export default PaymentScreen;

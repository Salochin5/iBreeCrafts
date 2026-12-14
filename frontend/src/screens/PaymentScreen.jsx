import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { Form, Button, Col } from "react-bootstrap";
import { useDispatch, useSelector } from "react-redux";
import FormContainer from "../components/FormContainer";
import CheckoutSteps from "../components/CheckoutSteps";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import { savePaymentMethod } from "../slices/cartSlice";
import useStore from "../hooks/useStore";
import { PAYMENT_LABELS } from "../utils/format";

const METHOD_KEYS = { "M-Pesa": "mpesa", PayPal: "paypal", Manual: "manual" };

const PaymentScreen = () => {
 const cart = useSelector((state) => state.cart);
 const { paymentMethods, isLoading } = useStore();
 const available = Object.keys(METHOD_KEYS).filter((m) => paymentMethods[METHOD_KEYS[m]]);
 const [chosen, setChosen] = useState(cart.paymentMethod);
 const paymentMethod = available.includes(chosen) ? chosen : available[0];

 const dispatch = useDispatch();
 const navigate = useNavigate();

 const hasDetails = cart.shippingAddress?.address || cart.contactDetails?.whatsapp;
 if (!hasDetails) return <Navigate to='/shipping' replace />;
 if (isLoading) return <Loader />;

 const submitHandler = (e) => {
  e.preventDefault();
  dispatch(savePaymentMethod(paymentMethod));
  navigate("/placeorder");
 };

 return (
  <FormContainer>
   <Meta title='Payment' />
   <CheckoutSteps step1 step2 step3 />
   <h1>Payment Method</h1>
   <Form onSubmit={submitHandler}>
    <Form.Group>
     <Form.Label as='legend'>Select Method</Form.Label>
     <Col>
      {available.map((method) => (
       <Form.Check
        key={method}
        type='radio'
        label={PAYMENT_LABELS[method]}
        id={`pay-${method}`}
        name='paymentMethod'
        value={method}
        checked={paymentMethod === method}
        onChange={(e) => setChosen(e.target.value)}
       ></Form.Check>
      ))}
     </Col>
    </Form.Group>

    <Button type='submit' variant='primary' className='my-2' disabled={!paymentMethod}>
     Continue
    </Button>
   </Form>
  </FormContainer>
 );
};

export default PaymentScreen;

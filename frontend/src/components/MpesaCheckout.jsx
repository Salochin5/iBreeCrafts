import { useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { Button, Form } from "react-bootstrap";
import Message from "./Message";
import { apiSlice } from "../slices/apiSlice";
import { useCheckMpesaMutation, useStartMpesaMutation } from "../slices/ordersApi";
import { errorMessage, formatPrice } from "../utils/format";

const PHONE_KEY = "mpesaPhone";
const POLL_MS = 4000;
const STOP_POLLING_MS = 2 * 60 * 1000;

const savedPhone = () => {
 try {
  return localStorage.getItem(PHONE_KEY) || "";
 } catch {
  return "";
 }
};

// Pay an order with M-Pesa: the buyer enters their Safaricom number, gets a
// prompt on the phone and enters their PIN there. This page then asks the
// server until the payment has landed or failed.
const MpesaCheckout = ({ order }) => {
 const dispatch = useDispatch();
 const [phone, setPhone] = useState(savedPhone);
 const [status, setStatus] = useState(null); // the server's "mpesa" answer
 const [polling, setPolling] = useState(false);
 const [start, { isLoading: sending, error: sendError }] = useStartMpesaMutation();
 const [check, { isLoading: checking }] = useCheckMpesaMutation();
 const startedAt = useRef(0);
 const amount = Math.ceil(Math.round(order.totalPrice * 100) / 100);

 const refresh = (answer) => {
  setStatus(answer.mpesa);
  if (answer.order?.isPaid) {
   setPolling(false);
   dispatch(
    apiSlice.util.invalidateTags([
     { type: "Order", id: order._id },
     { type: "Order", id: "MINE" },
     { type: "Product", id: "LIST" },
    ])
   );
  } else if (answer.mpesa?.state !== "pending") {
   setPolling(false);
  }
 };

 useEffect(() => {
  if (!polling) return undefined;
  const timer = setInterval(async () => {
   if (Date.now() - startedAt.current > STOP_POLLING_MS) {
    setPolling(false);
    return;
   }
   try {
    refresh(await check(order._id).unwrap());
   } catch {
    // keep trying until it stops
   }
  }, POLL_MS);
  return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [polling, order._id]);

 const send = async (e) => {
  e.preventDefault();
  try {
   const answer = await start({ orderId: order._id, phone }).unwrap();
   try {
    localStorage.setItem(PHONE_KEY, phone);
   } catch {
    // not saved: fine
   }
   startedAt.current = Date.now();
   refresh(answer);
   setPolling(true);
  } catch {
   // shown below
  }
 };

 const checkNow = async () => {
  try {
   refresh(await check(order._id).unwrap());
  } catch {
   // the next try will tell
  }
 };

 const waiting = status?.state === "pending";

 return (
  <div data-testid='mpesa-checkout'>
   <h3 className='h5 pt-0'>Pay with M-Pesa</h3>
   {waiting ? (
    <>
     <Message variant='info'>
      Check your phone ({status.phone}) and enter your M-Pesa PIN to pay{" "}
      <strong>{formatPrice(status.amount, "KES")}</strong>.
     </Message>
     <Button variant='outline-secondary' className='w-100' disabled={checking} onClick={checkNow}>
      I've paid, check now
     </Button>
     {!polling && (
      <Button variant='link' className='w-100' onClick={() => setStatus(null)}>
       Didn't get the prompt? Send it again
      </Button>
     )}
    </>
   ) : (
    <Form onSubmit={send}>
     {status?.state === "failed" && <Message variant='warning'>{status.message}</Message>}
     {sendError && <Message variant='danger'>{errorMessage(sendError)}</Message>}
     <Form.Group controlId='mpesaPhone'>
      <Form.Label>Safaricom number</Form.Label>
      <Form.Control
       type='tel'
       inputMode='tel'
       autoComplete='tel'
       placeholder='0712 345 678'
       required
       value={phone}
       onChange={(e) => setPhone(e.target.value)}
      />
     </Form.Group>
     <Button type='submit' variant='success' className='w-100 my-2' disabled={sending || !phone.trim()}>
      {status?.state === "failed" ? "Try again" : `Pay ${formatPrice(amount, "KES")}`}
     </Button>
     <div className='small text-muted'>You'll get a prompt on your phone to enter your M-Pesa PIN.</div>
    </Form>
   )}
  </div>
 );
};

export default MpesaCheckout;

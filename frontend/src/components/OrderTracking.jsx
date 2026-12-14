import { useState } from "react";
import { Button, Form, ListGroup } from "react-bootstrap";
import Message from "./Message";
import { useUpdateOrderStatusMutation } from "../slices/ordersApi";
import { errorMessage } from "../utils/format";
import { STATUS_STEPS, STATUS_LABELS, expectedText, shortDate } from "../utils/tracking";

// The buyer's view: steps done so far, the expected date and the shop's notes.
export const OrderTracking = ({ order }) => {
 const current = order.isDelivered
  ? STATUS_STEPS.length - 1
  : STATUS_STEPS.findIndex(([key]) => key === order.status);
 const steps = [["placed", "Placed"], ["paid", "Paid"], ...STATUS_STEPS];
 const reached = (i) => (i === 0 ? true : i === 1 ? order.isPaid : order.isPaid && i - 2 <= current);
 const expected = expectedText(order);

 return (
  <div data-testid='order-tracking'>
   <ol className='order-steps'>
    {steps.map(([key, label], i) => (
     <li key={key} className={reached(i) ? "done" : ""} aria-current={reached(i) && !reached(i + 1) ? "step" : undefined}>
      {label}
     </li>
    ))}
   </ol>
   {order.isDelivered ? (
    <Message variant='success'>Delivered on {shortDate(order.deliveredAt)}</Message>
   ) : (
    expected && <p className='mb-2' data-testid='expected'><i className='fas fa-truck'></i> {expected}</p>
   )}
   {order.tracking?.length > 0 && (
    <ListGroup variant='flush' className='small'>
     {[...order.tracking].reverse().map((t, i) => (
      <ListGroup.Item key={i} className='px-0'>
       <strong>{shortDate(t.at)}</strong>: {STATUS_LABELS[t.status] ?? t.status}
       {t.note && <span className='d-block text-muted'>{t.note}</span>}
      </ListGroup.Item>
     ))}
    </ListGroup>
   )}
  </div>
 );
};

// The admin moves the order on. Never backwards.
export const StatusForm = ({ order }) => {
 const current = STATUS_STEPS.findIndex(([key]) => key === order.status);
 const choices = STATUS_STEPS.filter((_, i) => i >= current);
 const [status, setStatus] = useState(choices[current >= 0 ? 1 : 0]?.[0] ?? choices[0][0]);
 const [note, setNote] = useState("");
 const [expectedBy, setExpectedBy] = useState(order.expectedBy ? order.expectedBy.substring(0, 10) : "");
 const [update, { isLoading, error }] = useUpdateOrderStatusMutation();

 const submitHandler = async (e) => {
  e.preventDefault();
  try {
   await update({ orderId: order._id, status, note, expectedBy }).unwrap();
   setNote("");
  } catch {
   // shown below
  }
 };

 return (
  <Form onSubmit={submitHandler} data-testid='status-form'>
   <h3 className='h5 pt-0'>Update the buyer</h3>
   {error && <Message variant='danger'>{errorMessage(error)}</Message>}
   <Form.Group controlId='orderStatus' className='mb-2'>
    <Form.Label>Where is it now?</Form.Label>
    <Form.Select value={status} onChange={(e) => setStatus(e.target.value)}>
     {choices.map(([key, label]) => (
      <option key={key} value={key}>
       {label}
      </option>
     ))}
    </Form.Select>
   </Form.Group>
   <Form.Group controlId='statusNote' className='mb-2'>
    <Form.Label>Note for the buyer (optional)</Form.Label>
    <Form.Control
     as='textarea'
     rows={2}
     maxLength={500}
     placeholder='e.g. Landed at JKIA, clearing customs'
     value={note}
     onChange={(e) => setNote(e.target.value)}
    />
   </Form.Group>
   <Form.Group controlId='expectedBy' className='mb-2'>
    <Form.Label>Expected by (optional)</Form.Label>
    <Form.Control type='date' value={expectedBy} onChange={(e) => setExpectedBy(e.target.value)} />
   </Form.Group>
   <Button type='submit' className='w-100' disabled={isLoading}>
    Save
   </Button>
  </Form>
 );
};

import { useEffect, useState } from "react";
import { Form, Button } from "react-bootstrap";
import Message from "./Message";
import { useSendEmailCodeMutation, useVerifyEmailMutation } from "../slices/usersApi";
import { errorMessage } from "../utils/format";

const RESEND_SECONDS = 60;

/**
 * The box where a buyer types the 6-digit code we emailed them.
 * A code goes out when they sign up; they can ask for a new one each minute.
 */
const VerifyEmail = ({ email, intro }) => {
 const [code, setCode] = useState("");
 const [wait, setWait] = useState(0);
 const [sendCode, { isLoading: sending, error: sendError, isSuccess: sent }] = useSendEmailCodeMutation();
 const [verify, { isLoading: checking, error: checkError }] = useVerifyEmailMutation();

 useEffect(() => {
  if (wait <= 0) return undefined;
  const t = setTimeout(() => setWait((w) => w - 1), 1000);
  return () => clearTimeout(t);
 }, [wait]);

 const resend = async () => {
  try {
   await sendCode().unwrap();
   setWait(RESEND_SECONDS);
  } catch (error) {
   const seconds = Number(errorMessage(error).match(/Wait (\d+) seconds/)?.[1]);
   if (seconds) setWait(seconds);
  }
 };

 const submit = async (e) => {
  e.preventDefault();
  try {
   await verify(code).unwrap();
  } catch {
   // shown below
  }
 };

 return (
  <div className='verify-email' data-testid='verify-email'>
   <h2 className='h5'>
    <i className='fas fa-envelope-open-text me-2' aria-hidden='true'></i>Confirm your email
   </h2>
   <p className='text-muted mb-2'>
    {intro ? `${intro} ` : ""}We emailed a 6-digit code to <strong>{email}</strong>. Type it here.
   </p>
   {sent && !sendError && <Message variant='success'>A new code is on its way. Check your spam folder too.</Message>}
   {sendError && !wait && <Message variant='danger'>{errorMessage(sendError)}</Message>}
   {checkError && <Message variant='danger'>{errorMessage(checkError)}</Message>}
   <Form onSubmit={submit} className='d-flex flex-wrap gap-2 align-items-start'>
    <Form.Control
     aria-label='Code from the email'
     inputMode='numeric'
     autoComplete='one-time-code'
     placeholder='123456'
     maxLength={7}
     required
     value={code}
     onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))}
     className='verify-code'
    />
    <Button type='submit' disabled={checking || code.replace(/\D/g, "").length !== 6}>
     Confirm
    </Button>
    <Button variant='link' type='button' onClick={resend} disabled={sending || wait > 0}>
     {wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}
    </Button>
   </Form>
  </div>
 );
};

export default VerifyEmail;

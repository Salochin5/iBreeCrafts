import { useState } from "react";
import { Link } from "react-router";
import { Form, Button, Row, Col } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import VerifyEmail from "../components/VerifyEmail";
import useStore from "../hooks/useStore";
import { useGetProfileQuery, useUpdateProfileMutation } from "../slices/usersApi";
import { errorMessage } from "../utils/format";

const ProfileForm = ({ user }) => {
 const [name, setName] = useState(user.name);
 const [email, setEmail] = useState(user.email);
 const [password, setPassword] = useState("");
 const [confirmPassword, setConfirmPassword] = useState("");
 const [currentPassword, setCurrentPassword] = useState("");
 const [message, setMessage] = useState(null);
 const needsCurrent = password !== "" || email.trim().toLowerCase() !== user.email;

 const [updateProfile, { isLoading, error, isSuccess }] = useUpdateProfileMutation();

 const submitHandler = async (e) => {
  e.preventDefault();
  if (password !== confirmPassword) {
   setMessage("Passwords do not match");
   return;
  }
  if (password && password.length < 8) {
   setMessage("Password must be at least 8 characters");
   return;
  }
  setMessage(null);
  try {
   await updateProfile({
    name,
    email,
    ...(password ? { password } : {}),
    ...(needsCurrent ? { currentPassword } : {}),
   }).unwrap();
   setPassword("");
   setConfirmPassword("");
   setCurrentPassword("");
  } catch {
   // shown below
  }
 };

 return (
  <>
   {message && <Message variant='danger'>{message}</Message>}
   {error && <Message variant='danger'>{errorMessage(error)}</Message>}
   {isSuccess && <Message variant='success'>Profile Updated</Message>}
   {isLoading && <Loader />}
   <Form onSubmit={submitHandler}>
    <Form.Group controlId='name'>
     <Form.Label>Name</Form.Label>
     <Form.Control
      type='text'
      placeholder='Enter name'
      value={name}
      onChange={(e) => setName(e.target.value)}
     ></Form.Control>
    </Form.Group>
    <Form.Group controlId='email'>
     <Form.Label>Email Address</Form.Label>
     <Form.Control
      type='email'
      placeholder='Enter email'
      value={email}
      onChange={(e) => setEmail(e.target.value)}
     ></Form.Control>
    </Form.Group>

    <Form.Group controlId='password'>
     <Form.Label>New Password</Form.Label>
     <Form.Control
      type='password'
      placeholder='At least 8 characters'
      autoComplete='new-password'
      minLength={8}
      value={password}
      onChange={(e) => setPassword(e.target.value)}
     ></Form.Control>
    </Form.Group>

    <Form.Group controlId='confirmpassword'>
     <Form.Label>Confirm Password</Form.Label>
     <Form.Control
      type='password'
      placeholder='Confirm password'
      autoComplete='new-password'
      value={confirmPassword}
      onChange={(e) => setConfirmPassword(e.target.value)}
     ></Form.Control>
    </Form.Group>

    {needsCurrent && (
     <Form.Group controlId='currentpassword'>
      <Form.Label>Current Password</Form.Label>
      <Form.Control
       type='password'
       placeholder='Needed to change your email or password'
       autoComplete='current-password'
       required
       value={currentPassword}
       onChange={(e) => setCurrentPassword(e.target.value)}
      ></Form.Control>
     </Form.Group>
    )}

    <Button type='submit' variant='primary' className='my-2' disabled={isLoading}>
     Update
    </Button>
   </Form>
  </>
 );
};

const ProfileScreen = () => {
 const { data: user, isLoading, error } = useGetProfileQuery();
 const { emailCodes } = useStore();

 return (
  <Row className='justify-content-center'>
   <Meta title='Profile' />
   <Col md={8} lg={6}>
    <h1>Profile</h1>
    {isLoading ? (
     <Loader />
    ) : error ? (
     <Message variant='danger'>{errorMessage(error)}</Message>
    ) : (
     <>
      {emailCodes && !user.isAdmin && !user.emailVerified && <VerifyEmail email={user.email} />}
      <ProfileForm key={`${user._id}-${user.email}`} user={user} />
     </>
    )}
    <p className='mt-4'>
     <Link to='/orders'>See your orders</Link>
    </p>
   </Col>
  </Row>
 );
};

export default ProfileScreen;

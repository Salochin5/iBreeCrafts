import { useState } from "react";
import { useNavigate } from "react-router";
import { Form, FormControl } from "react-bootstrap";

const SearchBox = () => {
 const navigate = useNavigate();
 const [keyword, setKeyword] = useState("");

 const submitHandler = (e) => {
  e.preventDefault();
  if (keyword.trim()) {
   navigate(`/search/${encodeURIComponent(keyword.trim())}`);
  } else {
   navigate("/");
  }
 };

 return (
  <Form
   onSubmit={submitHandler}
   className='d-flex my-2 my-lg-0 ms-lg-auto me-lg-3'
  >
   <FormControl
    type='text'
    name='q'
    value={keyword}
    onChange={(e) => setKeyword(e.target.value)}
    placeholder='Search Products...'
    aria-label='Search Products'
    className='me-2'
   ></FormControl>
   <button type='submit' className='btn btn-outline-success'>
    Search
   </button>
  </Form>
 );
};

export default SearchBox;

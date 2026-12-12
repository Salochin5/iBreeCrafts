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
   className='d-sm-flex'
   style={{ position: "absolute", left: "50%" }}
  >
   <FormControl
    type='text'
    name='q'
    value={keyword}
    onChange={(e) => setKeyword(e.target.value)}
    placeholder='Search Products...'
    aria-label='Search Products'
    style={{ borderRadius: "5%", marginRight: "15px" }}
   ></FormControl>
   <button type='submit' className='btn btn-outline-success my-2 my-sm-0'>
    Search
   </button>
  </Form>
 );
};

export default SearchBox;

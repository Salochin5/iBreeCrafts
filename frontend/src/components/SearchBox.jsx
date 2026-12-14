import { useState } from "react";
import { useNavigate } from "react-router";
import { Form } from "react-bootstrap";

const SearchBox = ({ className = "" }) => {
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
  <Form onSubmit={submitHandler} className={`search-box ${className}`} role='search'>
   <i className='fas fa-search' aria-hidden='true'></i>
   <input
    type='search'
    name='q'
    value={keyword}
    onChange={(e) => setKeyword(e.target.value)}
    placeholder='Search products...'
    aria-label='Search Products'
   />
   <button type='submit' className='visually-hidden'>
    Search
   </button>
  </Form>
 );
};

export default SearchBox;

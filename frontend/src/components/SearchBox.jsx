import { useEffect, useId, useState } from "react";
import { useNavigate } from "react-router";
import { Form } from "react-bootstrap";
import { useSuggestProductsQuery } from "../slices/productsApi";
import useMoney from "../hooks/useMoney";

// What the shopper typed, settled for a moment, so the store isn't asked on every key.
const useSettled = (value, ms = 200) => {
 const [settled, setSettled] = useState(value);
 useEffect(() => {
  const t = setTimeout(() => setSettled(value), ms);
  return () => clearTimeout(t);
 }, [value, ms]);
 return settled;
};

const SearchBox = ({ className = "" }) => {
 const navigate = useNavigate();
 const listId = useId();
 const { browsePrice } = useMoney();
 const [keyword, setKeyword] = useState("");
 const [open, setOpen] = useState(false);
 const [active, setActive] = useState(-1);

 const term = useSettled(keyword.trim());
 const { data: found = [] } = useSuggestProductsQuery(term, { skip: term.length < 2 });
 // The last option always searches for the words themselves.
 const options = term.length >= 2 && keyword.trim() === term ? found : [];
 const showList = open && options.length > 0;
 const count = options.length + 1;

 const close = () => {
  setOpen(false);
  setActive(-1);
 };

 const search = () => {
  close();
  const words = keyword.trim();
  navigate(words ? `/search/${encodeURIComponent(words)}` : "/");
 };

 const openProduct = (product) => {
  close();
  setKeyword("");
  navigate(`/product/${product._id}`);
 };

 const submitHandler = (e) => {
  e.preventDefault();
  if (showList && active >= 0 && active < options.length) openProduct(options[active]);
  else search();
 };

 const onKeyDown = (e) => {
  if (e.key === "Escape") {
   close();
   return;
  }
  if (!showList || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
  e.preventDefault();
  const step = e.key === "ArrowDown" ? 1 : -1;
  // Cycle through the options and back to the text box (-1).
  const n = count + 1;
  setActive((i) => ((i + 1 + step + n) % n) - 1);
 };

 const optionId = (i) => `${listId}-opt-${i}`;

 return (
  <Form onSubmit={submitHandler} className={`search-box ${className}`} role='search'>
   <i className='fas fa-search' aria-hidden='true'></i>
   <input
    type='search'
    name='q'
    value={keyword}
    onChange={(e) => {
     setKeyword(e.target.value);
     setOpen(true);
     setActive(-1);
    }}
    onFocus={() => setOpen(true)}
    onBlur={close}
    onKeyDown={onKeyDown}
    placeholder='Search products...'
    aria-label='Search Products'
    role='combobox'
    aria-autocomplete='list'
    aria-expanded={showList}
    aria-controls={listId}
    aria-activedescendant={showList && active >= 0 ? optionId(active) : undefined}
    autoComplete='off'
   />
   <button type='submit' className='visually-hidden'>
    Search
   </button>
   {showList && (
    <ul className='suggest-list' id={listId} role='listbox' aria-label='Suggestions'>
     {options.map((p, i) => (
      <li
       key={p._id}
       id={optionId(i)}
       role='option'
       aria-selected={active === i}
       className={active === i ? "active" : undefined}
       // Before the input's blur, which would close the list first.
       onMouseDown={(e) => e.preventDefault()}
       onClick={() => openProduct(p)}
      >
       <img src={p.image} alt='' />
       <span className='suggest-name'>{p.name}</span>
       <span className='suggest-price'>{browsePrice(p.price)}</span>
      </li>
     ))}
     <li
      id={optionId(options.length)}
      role='option'
      aria-selected={active === options.length}
      className={`suggest-all${active === options.length ? " active" : ""}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={search}
     >
      See all results for "{keyword.trim()}"
     </li>
    </ul>
   )}
  </Form>
 );
};

export default SearchBox;

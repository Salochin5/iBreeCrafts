import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Form, Button } from "react-bootstrap";
import useStore from "../hooks/useStore";
import { SORTS, readFilters, toQuery, bound } from "../utils/listFilters";

// Sort and filter controls above a product list. A change goes back to the
// first page of the list, with the choices kept in the address so they can be
// shared, survive a reload and stay on while paging.
// The two price boxes, starting from the range in force (remounted when it changes).
const PriceRange = ({ minPrice, maxPrice, onApply }) => {
 const { displayCurrency } = useStore();
 const [min, setMin] = useState(minPrice);
 const [max, setMax] = useState(maxPrice);
 const clean = (v) => bound(v.trim().replace(/,/g, ""));
 const currency = displayCurrency ? ` (${displayCurrency})` : "";
 return (
  <Form
   className='list-price'
   aria-label='Price range'
   onSubmit={(e) => {
    e.preventDefault();
    onApply({ minPrice: clean(min), maxPrice: clean(max) });
   }}
  >
   <Form.Control
    size='sm'
    inputMode='decimal'
    placeholder='Min'
    aria-label={`Lowest price${currency}`}
    value={min}
    onChange={(e) => setMin(e.target.value)}
   />
   <span aria-hidden='true'>–</span>
   <Form.Control
    size='sm'
    inputMode='decimal'
    placeholder='Max'
    aria-label={`Highest price${currency}`}
    value={max}
    onChange={(e) => setMax(e.target.value)}
   />
   <Button type='submit' size='sm' variant='outline-secondary'>
    Apply
   </Button>
  </Form>
 );
};

const ListTools = ({ basePath }) => {
 const [params] = useSearchParams();
 const navigate = useNavigate();
 const current = readFilters(params);
 const active = Boolean(current.minPrice || current.maxPrice || current.inStock);
 const go = (next) => navigate(`${basePath}${toQuery({ ...current, ...next })}`);

 return (
  <div className='list-tools'>
   <Form.Group controlId='list-sort' className='list-sort'>
    <Form.Label>Sort by</Form.Label>
    <Form.Select size='sm' value={current.sort} onChange={(e) => go({ sort: e.target.value })}>
     {SORTS.map(([key, label]) => (
      <option key={key} value={key}>
       {label}
      </option>
     ))}
    </Form.Select>
   </Form.Group>
   <PriceRange
    key={`${current.minPrice}-${current.maxPrice}`}
    minPrice={current.minPrice}
    maxPrice={current.maxPrice}
    onApply={go}
   />
   <Form.Check
    type='switch'
    id='list-stock'
    className='list-stock'
    label='In stock only'
    checked={current.inStock}
    onChange={(e) => go({ inStock: e.target.checked })}
   />
   {active && (
    <Button
     size='sm'
     variant='link'
     className='list-clear'
     onClick={() => go({ minPrice: "", maxPrice: "", inStock: false })}
    >
     Clear filters
    </Button>
   )}
  </div>
 );
};

export default ListTools;

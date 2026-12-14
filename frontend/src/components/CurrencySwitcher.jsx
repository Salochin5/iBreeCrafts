import { Form } from "react-bootstrap";
import useMoney, { setViewCurrency } from "../hooks/useMoney";

// Lets buyers see prices in another currency. Hidden unless the shop lists some.
const CurrencySwitcher = () => {
 const { choices, current, displayCurrency } = useMoney();
 if (choices.length < 2) return null;
 return (
  <Form.Select
   size='sm'
   aria-label='Show prices in'
   className='currency-switcher my-2 my-lg-0 me-lg-2'
   value={current}
   onChange={(e) => setViewCurrency(e.target.value === displayCurrency ? "" : e.target.value)}
  >
   {choices.map((c) => (
    <option key={c} value={c}>
     {c}
    </option>
   ))}
  </Form.Select>
 );
};

export default CurrencySwitcher;

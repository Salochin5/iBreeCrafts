import { Pagination } from "react-bootstrap";
import { Link } from "react-router";

const Paginate = ({ pages, page, isAdmin = false, keyword = "", category = "" }) => {
 if (!(pages > 1)) return null;
 const to = (n) =>
  isAdmin
   ? `/admin/productlist/${n}`
   : category
   ? `/category/${encodeURIComponent(category)}/page/${n}`
   : keyword
   ? `/search/${encodeURIComponent(keyword)}/page/${n}`
   : `/page/${n}`;
 return (
  <Pagination>
   {[...Array(pages).keys()].map((x) => (
    <Pagination.Item key={x + 1} as={Link} to={to(x + 1)} active={x + 1 === page}>
     {x + 1}
    </Pagination.Item>
   ))}
  </Pagination>
 );
};

export default Paginate;

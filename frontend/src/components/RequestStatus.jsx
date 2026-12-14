import { Badge } from "react-bootstrap";

const LOOK = {
 requested: ["secondary", "Waiting for a price"],
 quoted: ["warning", "Price ready"],
 expired: ["light", "Price expired"],
 accepted: ["success", "Ordered"],
 declined: ["danger", "Declined"],
 cancelled: ["light", "Cancelled"],
};

const RequestStatus = ({ request }) => {
 const key = request.expired ? "expired" : request.status;
 const [bg, label] = LOOK[key] ?? ["secondary", key];
 return (
  <Badge bg={bg} text={bg === "warning" || bg === "light" ? "dark" : undefined} data-testid='request-status'>
   {label}
  </Badge>
 );
};

export default RequestStatus;

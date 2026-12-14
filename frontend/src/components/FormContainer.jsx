import { Container, Row, Col } from "react-bootstrap";

const FormContainer = ({ children }) => {
 return (
  <Container className='px-0'>
   <Row className='justify-content-md-center'>
    <Col xs={12} md={8} lg={6}>
     <div className='form-panel'>{children}</div>
    </Col>
   </Row>
  </Container>
 );
};

export default FormContainer;

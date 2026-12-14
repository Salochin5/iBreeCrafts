// Three soft dots while something loads.
const Loader = () => {
 return (
  <div className='loader' role='status'>
   <span></span>
   <span></span>
   <span></span>
   <span className='visually-hidden'>Loading</span>
  </div>
 );
};

export default Loader;

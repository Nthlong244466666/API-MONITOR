import { forwardRef } from 'react';
import { controlClass } from './controlStyles';

const Input = forwardRef(function Input({ preset = 'reports', className = '', ...props }, ref) {
  return <input {...props} ref={ref} className={`${controlClass('input', preset)} ${className}`.trim()} />;
});
export default Input;

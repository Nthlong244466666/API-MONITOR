import { forwardRef } from 'react';
import { controlClass } from './controlStyles';

const Button = forwardRef(function Button(
  { preset = 'reports', tone = 'button', className = '', type = 'button', unstyled = false, ...props },
  ref,
) {
  return (
    <button
      {...props}
      type={type}
      ref={ref}
      className={unstyled ? className : `${controlClass(tone, preset)} ${className}`.trim()}
    />
  );
});
export default Button;

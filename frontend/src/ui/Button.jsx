import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n/LangProvider.jsx';

/** variant: primary | secondary | ghost | danger. Pass `to` for navigation, `href` for external links. */
const Button = forwardRef(function Button({ variant = 'primary', size, busy = false, to, href, className = '', children, disabled, ...rest }, ref) {
  const { tx } = useT();
  children = tx(children);
  const cls = `btn btn--${variant}${size ? ` btn--${size}` : ''}${busy ? ' is-busy' : ''} ${className}`.trim();
  if (to) return <Link ref={ref} to={to} className={cls} {...rest}>{children}</Link>;
  if (href) return <a ref={ref} href={href} className={cls} {...rest}>{children}</a>;
  return (
    <button ref={ref} type="button" className={cls} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy && <span className="btn__spin" aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
});
export default Button;

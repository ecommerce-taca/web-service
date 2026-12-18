import PropTypes from 'prop-types';
import tacaLogo from '../assets/taca-logo.js';

const BrandLogo = ({
  alt = 'Taca',
  className = '',
  width = 204,
  height = 46,
  decorative = false,
  src = tacaLogo,
  ...props
}) => {
  return (
    <img
      src={src}
      alt={decorative ? '' : alt}
      aria-hidden={decorative ? 'true' : undefined}
      width={width}
      height={height}
      decoding="async"
      className={`block h-auto w-auto max-w-full ${className}`.trim()}
      draggable="false"
      {...props}
    />
  );
};

BrandLogo.propTypes = {
  alt: PropTypes.string,
  className: PropTypes.string,
  width: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  height: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  decorative: PropTypes.bool,
  src: PropTypes.string,
};

export default BrandLogo;

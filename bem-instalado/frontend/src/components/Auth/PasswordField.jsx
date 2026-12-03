import { useState } from 'react';

function EyeIcon({ off }) {
  const common = {
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    strokeWidth: 1.8,
  };

  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M3.8 12s3.1-5 8.2-5 8.2 5 8.2 5-3.1 5-8.2 5-8.2-5-8.2-5Z" {...common} />
      <circle cx="12" cy="12" r="2.2" {...common} />
      {off ? <path d="m4.5 4.5 15 15" {...common} /> : null}
    </svg>
  );
}

export default function PasswordField({
  label,
  name,
  value,
  onChange,
  placeholder,
  autoComplete,
}) {
  const [visible, setVisible] = useState(false);

  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <div className="field-with-action">
        <input
          autoComplete={autoComplete}
          className="field-input field-input-with-action"
          name={name}
          onChange={onChange}
          placeholder={placeholder}
          type={visible ? 'text' : 'password'}
          value={value}
        />
        <button
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          aria-pressed={visible}
          className="field-action"
          onClick={() => setVisible((current) => !current)}
          type="button"
        >
          <EyeIcon off={visible} />
        </button>
      </div>
    </label>
  );
}

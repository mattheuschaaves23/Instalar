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
  error = '',
  hint = '',
  required = false,
}) {
  const [visible, setVisible] = useState(false);
  const errorId = error ? `${name}-erro` : undefined;
  const hintId = hint ? `${name}-ajuda` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <label className="block">
      <span className="field-label">{label}{required ? <span aria-hidden="true" className="field-obrigatorio"> *</span> : null}</span>
      <div className="field-with-action">
        <input
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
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
      {error ? <p className="field-error" id={errorId} role="alert">{error}</p> : null}
      {hint && !error ? <p className="field-ajuda" id={hintId}>{hint}</p> : null}
    </label>
  );
}

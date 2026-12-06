import React from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';

function isTextValue(value) {
  return typeof value === 'string' && Number.isNaN(Number(value));
}

function formatValue(value, digits = 0) {
  if (value === null || value === undefined || value === '') return '—';
  if (isTextValue(value)) return value;
  if (Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0
  }).format(Number(value));
}

export default function KpiCard({
  icon: Icon,
  label,
  value,
  unit = '',
  digits = 0,
  delta,
  hint,
  tone = 'default',
  variant = 'default'
}) {
  const textValue = isTextValue(value);
  const hasDelta =
    !textValue && Boolean(delta) && Number.isFinite(delta.value) && delta.value !== 0;
  const DeltaIcon = !hasDelta ? Minus : delta.value > 0 ? ArrowUpRight : ArrowDownRight;
  const deltaClass = !hasDelta ? 'is-flat' : delta.good ? 'is-good' : 'is-bad';
  const deltaLabel = hasDelta
    ? Math.abs(delta.value).toLocaleString('id-ID', { maximumFractionDigits: 1 })
    : 'stabil';
  const variantClass = variant !== 'default' ? ` fs-gold-kpi--${variant}` : '';

  const deltaNode = delta ? (
    <span className={`fs-gold-kpi__delta ${deltaClass}`}>
      <DeltaIcon size={13} />
      {deltaLabel}
    </span>
  ) : null;

  return (
    <article className={`fs-gold-kpi fs-gold-kpi--${tone}${variantClass}`}>
      <div className="fs-gold-kpi__top">
        {Icon && (
          <span className="fs-gold-kpi__icon">
            <Icon size={16} />
          </span>
        )}
        <span className="fs-gold-kpi__label">{label}</span>
        {variant === 'primary' && deltaNode}
      </div>

      <div className="fs-gold-kpi__main">
        <strong className={`fs-gold-kpi__value ${textValue ? 'is-text' : ''}`}>
          {formatValue(value, digits)}
          {unit && !textValue && <small>{unit}</small>}
        </strong>
      </div>

      <div className="fs-gold-kpi__foot">
        {variant !== 'primary' && deltaNode}
        {hint && <span className="fs-gold-kpi__hint">{hint}</span>}
      </div>
    </article>
  );
}

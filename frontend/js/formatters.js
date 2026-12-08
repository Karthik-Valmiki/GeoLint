/**
 * GeoLint Pure Formatting, Unit Conversion & CSV Export Utilities
 */

const AREA_FACTORS = {
  m2: { factor: 1, label: 'm²', decimals: 1 },
  ha: { factor: 1 / 10_000, label: 'ha', decimals: 2 },
  km2: { factor: 1 / 1_000_000, label: 'km²', decimals: 3 },
  acres: { factor: 1 / 4_046.8564224, label: 'acres', decimals: 2 },
};

const DISTANCE_FACTORS = {
  m: { factor: 1, label: 'm', decimals: 1 },
  km: { factor: 1 / 1_000, label: 'km', decimals: 2 },
};

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatNumber(value, maxDecimals = 2) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(undefined, {
    minimumFractionDigits: value === 0 ? 0 : Math.min(2, maxDecimals),
    maximumFractionDigits: maxDecimals,
  }).format(value);
}

export function convertArea(squareMeters, unit = 'ha') {
  if (!Number.isFinite(squareMeters)) return null;
  const spec = AREA_FACTORS[unit] || AREA_FACTORS.ha;
  return {
    value: squareMeters * spec.factor,
    unitLabel: spec.label,
    decimals: spec.decimals,
  };
}

export function formatArea(squareMeters, unit = 'ha') {
  if (!Number.isFinite(squareMeters)) return '—';
  const { value, unitLabel, decimals } = convertArea(squareMeters, unit);
  // Show extra precision when converting tiny areas to km² or ha so non-zero values don't appear as 0.00
  let effectiveDecimals = decimals;
  if (value > 0 && value < 0.01) {
    effectiveDecimals = 4;
  } else if (unit === 'm2' && value >= 100) {
    effectiveDecimals = 0;
  }
  return `${formatNumber(value, effectiveDecimals)} ${unitLabel}`;
}

export function convertDistance(meters, unit = 'km') {
  if (!Number.isFinite(meters)) return null;
  const spec = DISTANCE_FACTORS[unit] || DISTANCE_FACTORS.km;
  return {
    value: meters * spec.factor,
    unitLabel: spec.label,
    decimals: spec.decimals,
  };
}

export function formatDistance(meters, unit = 'km') {
  if (!Number.isFinite(meters)) return '—';
  const { value, unitLabel, decimals } = convertDistance(meters, unit);
  let effectiveDecimals = decimals;
  if (value > 0 && value < 0.01) {
    effectiveDecimals = 4;
  } else if (unit === 'm' && value >= 100) {
    effectiveDecimals = 0;
  }
  return `${formatNumber(value, effectiveDecimals)} ${unitLabel}`;
}

export function normalizeGeometryCategory(geometryType) {
  const g = String(geometryType || '').toLowerCase();
  if (g.includes('polygon')) return 'polygon';
  if (g.includes('line')) return 'line';
  if (g.includes('point')) return 'point';
  return 'other';
}

export function friendlyGeometryLabel(geometryType) {
  const g = String(geometryType || '');
  switch (g) {
    case 'Polygon':
      return 'Polygon';
    case 'MultiPolygon':
      return 'Multi-Polygon';
    case 'LineString':
      return 'Line';
    case 'MultiLineString':
      return 'Multi-Line';
    case 'Point':
      return 'Point';
    case 'MultiPoint':
      return 'Multi-Point';
    default:
      return g || 'Feature';
  }
}

export function formatFeatureMeasurement(feature, areaUnit = 'ha', distUnit = 'km') {
  if (feature.measurement_type === 'AREA' && Number.isFinite(feature.measurement_value)) {
    return formatArea(feature.measurement_value, areaUnit);
  }
  if (feature.measurement_type === 'LENGTH' && Number.isFinite(feature.measurement_value)) {
    return formatDistance(feature.measurement_value, distUnit);
  }
  return '—';
}

const NAME_CANDIDATE_KEYS = [
  'name',
  'title',
  'label',
  'parcel_name',
  'parcelname',
  'parcel_id',
  'parcelid',
  'road_name',
  'route_name',
  'layer',
  'id',
];

/**
 * Derive a clean human-readable feature name from properties, falling back to Feature #N.
 */
export function deriveFeatureName(feature, fallbackNumber) {
  const props = feature?.properties;
  if (props && typeof props === 'object') {
    const entries = Object.entries(props);
    for (const candidate of NAME_CANDIDATE_KEYS) {
      const match = entries.find(
        ([k, v]) => k.toLowerCase() === candidate && v !== null && v !== undefined && String(v).trim() !== ''
      );
      if (match) {
        return { name: String(match[1]).trim(), usedKey: match[0] };
      }
    }
  }
  const indexLabel = Number.isFinite(feature?.feature_index) ? feature.feature_index + 1 : fallbackNumber;
  return { name: `Feature #${indexLabel}`, usedKey: null };
}

/**
 * Build a concise 2-attribute summary string for table preview.
 */
export function summarizeAttributes(properties, excludeKey = null) {
  if (!properties || typeof properties !== 'object') return '—';
  const parts = [];
  for (const [key, val] of Object.entries(properties)) {
    if (excludeKey && key === excludeKey) continue;
    if (val === null || val === undefined) continue;
    const str = String(val).trim();
    if (!str) continue;
    parts.push(str);
    if (parts.length >= 2) break;
  }
  return parts.length > 0 ? parts.join(' · ') : '—';
}

export function formatPropertyKey(key) {
  return String(key)
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generate and trigger a client-side CSV download for the displayed features.
 */
export function exportMeasurementsCsv({ filename, features, areaUnit, distUnit }) {
  const attributeKeys = [];
  const seenKeys = new Set();

  for (const item of features) {
    const props = item.properties;
    if (props && typeof props === 'object') {
      for (const key of Object.keys(props)) {
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          attributeKeys.push(key);
        }
      }
    }
  }

  const headers = [
    '#',
    'Layer',
    'Feature Name',
    'Geometry Type',
    'Measurement Type',
    'Measurement Value',
    'Measurement Unit',
    ...attributeKeys.map(formatPropertyKey),
  ];

  const rows = features.map((item, idx) => {
    let convertedValue = '';
    let unitLabel = '';

    if (item.measurement_type === 'AREA' && Number.isFinite(item.measurement_value)) {
      const res = convertArea(item.measurement_value, areaUnit);
      convertedValue = res.value;
      unitLabel = res.unitLabel;
    } else if (item.measurement_type === 'LENGTH' && Number.isFinite(item.measurement_value)) {
      const res = convertDistance(item.measurement_value, distUnit);
      convertedValue = res.value;
      unitLabel = res.unitLabel;
    }

    const baseCells = [
      idx + 1,
      item.datasetName || '',
      item.displayName || '',
      friendlyGeometryLabel(item.geometry_type),
      item.measurement_type === 'AREA'
        ? 'Area'
        : item.measurement_type === 'LENGTH'
          ? 'Distance'
          : 'Point',
      convertedValue,
      unitLabel,
    ];

    const attrCells = attributeKeys.map((key) => {
      const val = item.properties?.[key];
      return val === null || val === undefined ? '' : val;
    });

    return [...baseCells, ...attrCells].map(escapeCsvCell).join(',');
  });

  const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const stem = (filename || 'geolint').replace(/\.[^/.]+$/, '');
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${stem}_measurements.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

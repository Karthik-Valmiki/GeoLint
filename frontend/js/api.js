/**
 * GeoLint API Client & User-Friendly Error Translator
 * Connects to the measurement backend using relative same-origin paths by default,
 * with an optional configurable base URL override.
 */

const CONFIG_STORAGE_KEY = 'geolint_api_base';

/**
 * Resolve optional API base URL without exposing internal endpoints in the UI.
 * Defaults to '' (same-origin relative paths).
 */
export function getApiBaseUrl() {
  if (typeof window !== 'undefined') {
    if (typeof window.GEOLINT_API_BASE === 'string' && window.GEOLINT_API_BASE.trim()) {
      return window.GEOLINT_API_BASE.trim().replace(/\/+$/, '');
    }
    const params = new URLSearchParams(window.location.search);
    const paramBase = params.get('api');
    if (paramBase && paramBase.trim()) {
      return paramBase.trim().replace(/\/+$/, '');
    }
    try {
      const stored = window.localStorage.getItem(CONFIG_STORAGE_KEY);
      if (stored && stored.trim()) {
        return stored.trim().replace(/\/+$/, '');
      }
    } catch {
      // Ignore storage access errors in private browsing modes.
    }
  }
  return '';
}

function buildUrl(path) {
  return `${getApiBaseUrl()}${path}`;
}

/**
 * Translate HTTP status codes and backend error strings into calm,
 * actionable, non-technical guidance for users.
 */
export function translateErrorMessage({ status, detail, filename = '' } = {}) {
  const raw = String(detail || '').trim();
  const lower = raw.toLowerCase();
  const ext = filename.split('.').pop()?.toLowerCase() || '';

  if (status === 413 || lower.includes('too large') || lower.includes('exceed')) {
    if (ext === 'kml' || lower.includes('kml')) {
      return 'KML files must be 5 MB or smaller. Try simplifying vertices or splitting layers into smaller files.';
    }
    if (lower.includes('extracted')) {
      return 'The files inside this ZIP archive exceed the 100 MB uncompressed limit. Try compressing fewer layers per archive.';
    }
    return 'Shapefile ZIPs must be 20 MB or smaller. Try archiving one Shapefile layer at a time.';
  }

  if (status === 415 || lower.includes('unsupported file type')) {
    return 'Only .kml files and Shapefile .zip archives are supported.';
  }

  if (lower.includes('missing required shapefile') || lower.includes('.prj missing') || lower.includes('no crs information')) {
    return 'Shapefile ZIPs must include .shp, .shx, .dbf, and .prj files.';
  }

  if (lower.includes('unsupported file') && lower.includes('inside zip')) {
    return 'This ZIP contains extra or unsupported files. Please zip only the Shapefile components (.shp, .shx, .dbf, and .prj).';
  }

  if (lower.includes('not a valid zip') || lower.includes('corrupt') || lower.includes('cannot extract zip')) {
    return 'This file does not appear to be a valid, unencrypted ZIP archive. Please re-compress your Shapefile and try again.';
  }

  if (lower.includes('empty')) {
    return 'The uploaded file appears to be empty. Please choose a valid KML or Shapefile archive.';
  }

  if (lower.includes('malformed kml') || lower.includes('xml')) {
    return 'This KML file appears to be incomplete or formatted incorrectly. Try re-exporting it from your mapping application.';
  }

  if (lower.includes('crs') || lower.includes('projection') || lower.includes('coordinate')) {
    return 'We could not read the coordinate reference system for this file. Ensure your Shapefile includes a valid .prj file.';
  }

  if (lower.includes('fiona') || lower.includes('shapefile parse error') || lower.includes('no .shp file')) {
    return 'We could not read a valid Shapefile from this archive. Make sure .shp, .shx, .dbf, and .prj files share the same name.';
  }

  if (status === 422) {
    return 'Shapefile ZIPs must be under 20 MB and include .shp, .shx, .dbf, and .prj files.';
  }

  if (status === 404) {
    return 'This measurement session is no longer available. Please upload your map file again.';
  }

  if (status >= 500 || lower.includes('worker') || lower.includes('retries') || lower.includes('storage')) {
    return 'We ran into a temporary issue while measuring your file. Please try uploading it again.';
  }

  return 'We could not measure this file. Please verify it is a valid .kml or Shapefile .zip archive and try again.';
}

async function parseErrorDetail(response) {
  try {
    const data = await response.json();
    return data?.detail || data?.message || '';
  } catch {
    return '';
  }
}

/**
 * POST /api/files/
 * Uploads a .kml or .zip file using multipart/form-data.
 */
export async function uploadMapFile(file, signal) {
  const formData = new FormData();
  formData.append('file', file);

  let response;
  try {
    response = await fetch(buildUrl('/api/files/'), {
      method: 'POST',
      body: formData,
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Unable to reach the measurement service. Check your connection and try again.');
  }

  if (!response.ok) {
    const detail = await parseErrorDetail(response);
    throw new Error(
      translateErrorMessage({
        status: response.status,
        detail,
        filename: file?.name || '',
      })
    );
  }

  return response.json();
}

/**
 * GET /api/files/{file_id}/
 * Fetches current processing status & dataset summaries.
 */
export async function fetchFileStatus(fileId, signal) {
  let response;
  try {
    response = await fetch(buildUrl(`/api/files/${encodeURIComponent(fileId)}/`), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Connection interrupted while checking measurement progress. Please try again.');
  }

  if (!response.ok) {
    const detail = await parseErrorDetail(response);
    throw new Error(translateErrorMessage({ status: response.status, detail }));
  }

  return response.json();
}

/**
 * GET /api/files/{file_id}/measurements/
 * Fetches all measured datasets and features once processing completes.
 */
export async function fetchMeasurements(fileId, signal) {
  let response;
  try {
    response = await fetch(buildUrl(`/api/files/${encodeURIComponent(fileId)}/measurements/`), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Unable to load your measurement report. Please try again.');
  }

  if (!response.ok) {
    const detail = await parseErrorDetail(response);
    throw new Error(translateErrorMessage({ status: response.status, detail }));
  }

  return response.json();
}

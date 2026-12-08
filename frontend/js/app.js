/**
 * GeoLint Application Controller (Vanilla ES6+)
 * Manages Landing Overview, Workspace Upload, Live Polling, and Measurement Report views.
 */

import {
  fetchFileStatus,
  fetchMeasurements,
  translateErrorMessage,
  uploadMapFile,
} from './api.js';
import {
  deriveFeatureName,
  exportMeasurementsCsv,
  formatArea,
  formatDistance,
  formatFeatureMeasurement,
  formatFileSize,
  formatNumber,
  formatPropertyKey,
  friendlyGeometryLabel,
  normalizeGeometryCategory,
  summarizeAttributes,
} from './formatters.js';

const KML_MAX_BYTES = 5 * 1024 * 1024;
const ZIP_MAX_BYTES = 20 * 1024 * 1024;

// Application State
const state = {
  view: 'landing', // 'landing' | 'upload' | 'processing' | 'report'
  activeFile: null, // { name, sizeBytes, fileId }
  pollController: null,
  report: null, // { datasets: [...], allFeatures: [...] }
  selectedDatasetId: 'all', // 'all' | dataset_id
  areaUnit: 'ha',
  distUnit: 'km',
  geomFilter: 'all', // 'all' | 'polygon' | 'line' | 'point'
  searchQuery: '',
  selectedFeatureKey: null,
};

// DOM References
const els = {
  // Views
  viewLanding: document.getElementById('view-landing'),
  viewUpload: document.getElementById('view-upload'),
  viewProcessing: document.getElementById('view-processing'),
  viewReport: document.getElementById('view-report'),

  // Top Nav
  brandHomeLink: document.getElementById('brand-home-link'),
  landingNavLinks: document.getElementById('landing-nav-links'),
  navFilePill: document.getElementById('nav-file-pill'),
  navFileText: document.getElementById('nav-file-text'),
  navActionsLanding: document.getElementById('nav-actions-landing'),
  navActionsWorkspace: document.getElementById('nav-actions-workspace'),
  navActionsReport: document.getElementById('nav-actions-report'),

  // Nav & Landing Buttons
  navLaunchBtn: document.getElementById('nav-launch-btn'),
  heroLaunchBtn: document.getElementById('hero-launch-btn'),
  bottomLaunchBtn: document.getElementById('bottom-launch-btn'),
  navBackOverviewBtn: document.getElementById('nav-back-overview-btn'),
  navNewMeasurementBtn: document.getElementById('nav-new-measurement-btn'),
  navMeasureAnotherBtn: document.getElementById('nav-measure-another-btn'),
  navExportCsvBtn: document.getElementById('nav-export-csv-btn'),

  // Upload View
  dropzone: document.getElementById('dropzone'),
  fileInput: document.getElementById('file-input'),
  chooseFileBtn: document.getElementById('choose-file-btn'),
  uploadErrorBanner: document.getElementById('upload-error-banner'),
  uploadErrorTitle: document.getElementById('upload-error-title'),
  uploadErrorMessage: document.getElementById('upload-error-message'),
  uploadErrorDismiss: document.getElementById('upload-error-dismiss'),

  // Processing View
  processingProgressCard: document.getElementById('processing-progress-card'),
  processingFilename: document.getElementById('processing-filename'),
  processingFilesize: document.getElementById('processing-filesize'),
  processingPercent: document.getElementById('processing-percent'),
  processingProgressbar: document.getElementById('processing-progressbar'),
  processingProgressFill: document.getElementById('processing-progress-fill'),
  processingSteps: document.getElementById('processing-steps'),
  processingCancelBtn: document.getElementById('processing-cancel-btn'),
  processingErrorCard: document.getElementById('processing-error-card'),
  errorRecoveryFilename: document.getElementById('error-recovery-filename'),
  errorRecoveryMessage: document.getElementById('error-recovery-message'),
  errorTryAnotherBtn: document.getElementById('error-try-another-btn'),

  // Report View
  reportMobileFile: document.getElementById('report-mobile-file'),
  mobileMeasureAnotherBtn: document.getElementById('mobile-measure-another-btn'),
  mobileExportCsvBtn: document.getElementById('mobile-export-csv-btn'),
  kpiTotalArea: document.getElementById('kpi-total-area'),
  kpiTotalDistance: document.getElementById('kpi-total-distance'),
  kpiTotalFeatures: document.getElementById('kpi-total-features'),
  kpiLayerSummary: document.getElementById('kpi-layer-summary'),
  kpiGeometryMix: document.getElementById('kpi-geometry-mix'),
  mixBarPoly: document.getElementById('mix-bar-poly'),
  mixBarLine: document.getElementById('mix-bar-line'),
  mixBarPoint: document.getElementById('mix-bar-point'),
  datasetBar: document.getElementById('dataset-bar'),
  datasetTabs: document.getElementById('dataset-tabs'),
  reportWorkspaceGrid: document.getElementById('report-workspace-grid'),
  featureSearch: document.getElementById('feature-search'),
  featuresTableBody: document.getElementById('features-table-body'),
  emptyTableState: document.getElementById('empty-table-state'),
  emptyTableTitle: document.getElementById('empty-table-title'),
  emptyTableDesc: document.getElementById('empty-table-desc'),
  clearFiltersBtn: document.getElementById('clear-filters-btn'),
  tableFooterMeta: document.getElementById('table-footer-meta'),

  // Attribute Inspector
  inspectorBackdrop: document.getElementById('inspector-backdrop'),
  inspectorPanel: document.getElementById('inspector-panel'),
  inspectorTitle: document.getElementById('inspector-title'),
  inspectorGeomBadge: document.getElementById('inspector-geom-badge'),
  inspectorCloseBtn: document.getElementById('inspector-close-btn'),
  inspectorMeasurementBox: document.getElementById('inspector-measurement-box'),
  inspectorMeasurementLabel: document.getElementById('inspector-measurement-label'),
  inspectorMeasurementValue: document.getElementById('inspector-measurement-value'),
  inspectorRows: document.getElementById('inspector-rows'),
  projectionToggle: document.getElementById('projection-toggle'),
  projectionContent: document.getElementById('projection-content'),
  projLayer: document.getElementById('proj-layer'),
  projSourceCrs: document.getElementById('proj-source-crs'),
  projTargetCrs: document.getElementById('proj-target-crs'),
};

/* ==========================================================================
   View Navigation & Chrome Sync
   ========================================================================== */

function switchView(nextView) {
  state.view = nextView;

  els.viewLanding.classList.toggle('hidden', nextView !== 'landing');
  els.viewUpload.classList.toggle('hidden', nextView !== 'upload');
  els.viewProcessing.classList.toggle('hidden', nextView !== 'processing');
  els.viewReport.classList.toggle('hidden', nextView !== 'report');

  // Top nav chrome
  els.landingNavLinks.classList.toggle('hidden', nextView !== 'landing');
  els.navActionsLanding.classList.toggle('hidden', nextView !== 'landing');
  els.navActionsWorkspace.classList.toggle(
    'hidden',
    nextView !== 'upload' && nextView !== 'processing'
  );
  els.navActionsReport.classList.toggle('hidden', nextView !== 'report');

  const showFilePill =
    (nextView === 'processing' || nextView === 'report') && Boolean(state.activeFile);
  els.navFilePill.classList.toggle('hidden', !showFilePill);
  if (showFilePill && state.activeFile) {
    const label = `${state.activeFile.name} · ${formatFileSize(state.activeFile.sizeBytes)}`;
    els.navFileText.textContent = label;
    els.reportMobileFile.textContent = label;
  }

  window.scrollTo({ top: 0, behavior: 'auto' });
}

function abortActiveWork() {
  if (state.pollController) {
    state.pollController.abort();
    state.pollController = null;
  }
}

function goToLanding() {
  abortActiveWork();
  switchView('landing');
}

function goToUpload({ clearError = true } = {}) {
  abortActiveWork();
  if (clearError) {
    hideUploadError();
  }
  els.fileInput.value = '';
  switchView('upload');
}

/* ==========================================================================
   Upload Validation & Submission
   ========================================================================== */

function showUploadError(title, message) {
  els.uploadErrorTitle.textContent = title;
  els.uploadErrorMessage.textContent = message;
  els.uploadErrorBanner.classList.remove('hidden');
}

function hideUploadError() {
  els.uploadErrorBanner.classList.add('hidden');
  els.uploadErrorMessage.textContent = '';
}

function validateFileClientSide(file) {
  if (!file) {
    return { title: 'No file selected', message: 'Choose a .kml file or a Shapefile .zip archive.' };
  }

  const name = file.name || '';
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx).toLowerCase() : '';

  if (ext !== '.kml' && ext !== '.zip') {
    return {
      title: 'Unsupported file format',
      message: 'Only .kml files and Shapefile .zip archives are supported.',
    };
  }

  if (file.size === 0) {
    return {
      title: 'File is empty',
      message: 'The selected file has no data. Please choose a valid KML or Shapefile archive.',
    };
  }

  if (ext === '.kml' && file.size > KML_MAX_BYTES) {
    return {
      title: 'KML file exceeds 5 MB',
      message: 'KML files must be 5 MB or smaller. Try simplifying vertices or splitting layers.',
    };
  }

  if (ext === '.zip' && file.size > ZIP_MAX_BYTES) {
    return {
      title: 'Shapefile archive exceeds 20 MB',
      message: 'Shapefile ZIPs must be 20 MB or smaller compressed and include .shp, .shx, .dbf, and .prj files.',
    };
  }

  return null;
}

async function handleSelectedFile(file) {
  hideUploadError();
  const validationError = validateFileClientSide(file);
  if (validationError) {
    showUploadError(validationError.title, validationError.message);
    els.fileInput.value = '';
    return;
  }

  abortActiveWork();
  const controller = new AbortController();
  state.pollController = controller;

  state.activeFile = {
    name: file.name,
    sizeBytes: file.size,
  };

  enterProcessingState('uploading');

  try {
    const uploadResult = await uploadMapFile(file, controller.signal);
    if (controller.signal.aborted) return;

    const fileId = uploadResult.id;
    enterProcessingState('checking');
    await pollUntilReady(fileId, controller.signal);
  } catch (err) {
    if (err.name === 'AbortError') return;
    showProcessingError(err.message || 'Unable to measure this file. Please try another file.');
  }
}

/* ==========================================================================
   Processing Progress & Calm Polling
   ========================================================================== */

const STEP_ORDER = ['upload', 'validate', 'measure', 'ready'];

function setChecklistStage(activeStep, percent) {
  els.processingPercent.textContent = `${percent}%`;
  els.processingProgressbar.setAttribute('aria-valuenow', String(percent));
  els.processingProgressFill.style.width = `${percent}%`;

  const activeIdx = STEP_ORDER.indexOf(activeStep);
  const items = els.processingSteps.querySelectorAll('.checklist-item');

  items.forEach((item) => {
    const stepKey = item.dataset.step;
    const idx = STEP_ORDER.indexOf(stepKey);
    const caption = item.querySelector('.step-caption');

    item.classList.remove('is-done', 'is-active');
    if (idx < activeIdx || activeStep === 'complete') {
      item.classList.add('is-done');
      if (caption) caption.classList.add('hidden');
    } else if (idx === activeIdx) {
      item.classList.add('is-active');
      if (caption) caption.classList.remove('hidden');
    } else if (caption) {
      caption.classList.add('hidden');
    }
  });
}

function enterProcessingState(stage) {
  els.processingFilename.textContent = state.activeFile?.name || 'Map file';
  els.processingFilesize.textContent = formatFileSize(state.activeFile?.sizeBytes || 0);
  els.processingProgressCard.classList.remove('hidden');
  els.processingErrorCard.classList.add('hidden');
  switchView('processing');

  if (stage === 'uploading') {
    setChecklistStage('upload', 20);
  } else if (stage === 'checking') {
    setChecklistStage('validate', 42);
  } else if (stage === 'measuring') {
    setChecklistStage('measure', 72);
  } else if (stage === 'complete') {
    setChecklistStage('complete', 100);
  }
}

function showProcessingError(message) {
  els.processingProgressCard.classList.add('hidden');
  els.processingErrorCard.classList.remove('hidden');
  els.errorRecoveryFilename.textContent = state.activeFile?.name || '';
  els.errorRecoveryMessage.textContent = message;
  switchView('processing');
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function pollUntilReady(fileId, signal) {
  let delayMs = 900;
  let progressTick = 72;

  while (!signal.aborted) {
    const statusData = await fetchFileStatus(fileId, signal);
    if (signal.aborted) return;

    if (statusData.file_size_bytes && state.activeFile) {
      state.activeFile.sizeBytes = statusData.file_size_bytes;
    }

    const status = statusData.status;

    if (status === 'PENDING') {
      setChecklistStage('validate', 45);
    } else if (status === 'PROCESSING') {
      progressTick = Math.min(92, progressTick + 4);
      setChecklistStage('measure', progressTick);
    } else if (status === 'COMPLETED') {
      setChecklistStage('ready', 96);
      const measurements = await fetchMeasurements(fileId, signal);
      if (signal.aborted) return;

      setChecklistStage('complete', 100);
      await wait(280, signal);
      if (signal.aborted) return;

      hydrateReport(measurements);
      switchView('report');
      return;
    } else if (status === 'FAILED') {
      const friendly = translateErrorMessage({
        status: 422,
        detail: statusData.error_message,
        filename: state.activeFile?.name || '',
      });
      showProcessingError(friendly);
      return;
    }

    await wait(delayMs, signal);
    delayMs = Math.min(3000, Math.round(delayMs * 1.25));
  }
}

/* ==========================================================================
   Measurement Report Hydration, Filtering & Unit Switching
   ========================================================================== */

function hydrateReport(data) {
  const datasets = Array.isArray(data?.datasets) ? data.datasets : [];
  const allFeatures = [];

  datasets.forEach((ds) => {
    const features = Array.isArray(ds.features) ? ds.features : [];
    features.forEach((feat, idx) => {
      const { name, usedKey } = deriveFeatureName(feat, idx + 1);
      allFeatures.push({
        ...feat,
        key: `${ds.dataset_id}:${feat.id ?? idx}`,
        datasetId: ds.dataset_id,
        datasetName: ds.dataset_name || 'Layer',
        datasetCrs: ds.crs_code || '—',
        displayName: name,
        namePropertyKey: usedKey,
        geomCategory: normalizeGeometryCategory(feat.geometry_type),
        attrSummary: summarizeAttributes(feat.properties, usedKey),
      });
    });
  });

  state.report = { datasets, allFeatures };
  state.selectedDatasetId = 'all';
  state.geomFilter = 'all';
  state.searchQuery = '';
  state.selectedFeatureKey = null;
  els.featureSearch.value = '';

  syncSegmentedActive('[data-geom-filter]', 'geomFilter', 'all');
  syncSegmentedActive('[data-area-unit]', 'areaUnit', state.areaUnit);
  syncSegmentedActive('[data-dist-unit]', 'distUnit', state.distUnit);

  renderDatasetTabs();
  renderReport();
  closeInspector();
}

function getActiveDatasetFeatures() {
  if (!state.report) return [];
  if (state.selectedDatasetId === 'all') {
    return state.report.allFeatures;
  }
  return state.report.allFeatures.filter(
    (f) => String(f.datasetId) === String(state.selectedDatasetId)
  );
}

function getFilteredFeatures() {
  const base = getActiveDatasetFeatures();
  const query = state.searchQuery.trim().toLowerCase();

  return base.filter((feat) => {
    if (state.geomFilter !== 'all' && feat.geomCategory !== state.geomFilter) {
      return false;
    }
    if (!query) return true;

    if (feat.displayName.toLowerCase().includes(query)) return true;
    if (friendlyGeometryLabel(feat.geometry_type).toLowerCase().includes(query)) return true;
    if (feat.datasetName.toLowerCase().includes(query)) return true;

    if (feat.properties && typeof feat.properties === 'object') {
      for (const [k, v] of Object.entries(feat.properties)) {
        if (k.toLowerCase().includes(query)) return true;
        if (v !== null && v !== undefined && String(v).toLowerCase().includes(query)) {
          return true;
        }
      }
    }
    return false;
  });
}

function renderDatasetTabs() {
  const datasets = state.report?.datasets || [];
  if (datasets.length <= 1) {
    els.datasetBar.classList.add('hidden');
    els.datasetTabs.innerHTML = '';
    return;
  }

  els.datasetBar.classList.remove('hidden');
  els.datasetTabs.innerHTML = '';

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = `seg-btn ${state.selectedDatasetId === 'all' ? 'is-active' : ''}`;
  allBtn.setAttribute('role', 'tab');
  allBtn.setAttribute('aria-selected', String(state.selectedDatasetId === 'all'));
  allBtn.textContent = `All Layers (${datasets.length})`;
  allBtn.addEventListener('click', () => {
    state.selectedDatasetId = 'all';
    state.selectedFeatureKey = null;
    closeInspector();
    renderDatasetTabs();
    renderReport();
  });
  els.datasetTabs.appendChild(allBtn);

  datasets.forEach((ds) => {
    const isActive = String(state.selectedDatasetId) === String(ds.dataset_id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `seg-btn ${isActive ? 'is-active' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(isActive));
    btn.textContent = `${ds.dataset_name} (${ds.feature_count})`;
    btn.addEventListener('click', () => {
      state.selectedDatasetId = ds.dataset_id;
      state.selectedFeatureKey = null;
      closeInspector();
      renderDatasetTabs();
      renderReport();
    });
    els.datasetTabs.appendChild(btn);
  });
}

function renderSummaryKpis() {
  const features = getActiveDatasetFeatures();
  const datasets = state.report?.datasets || [];

  let totalAreaM2 = 0;
  let hasArea = false;
  let totalDistM = 0;
  let hasDist = false;

  let polyCount = 0;
  let lineCount = 0;
  let pointCount = 0;

  features.forEach((f) => {
    if (f.geomCategory === 'polygon') polyCount += 1;
    else if (f.geomCategory === 'line') lineCount += 1;
    else if (f.geomCategory === 'point') pointCount += 1;

    if (f.measurement_type === 'AREA' && Number.isFinite(f.measurement_value)) {
      totalAreaM2 += f.measurement_value;
      hasArea = true;
    } else if (f.measurement_type === 'LENGTH' && Number.isFinite(f.measurement_value)) {
      totalDistM += f.measurement_value;
      hasDist = true;
    }
  });

  els.kpiTotalArea.textContent = hasArea ? formatArea(totalAreaM2, state.areaUnit) : '—';
  els.kpiTotalDistance.textContent = hasDist ? formatDistance(totalDistM, state.distUnit) : '—';
  els.kpiTotalFeatures.textContent = formatNumber(features.length, 0);

  if (state.selectedDatasetId === 'all') {
    const layerWord = datasets.length === 1 ? 'layer' : 'layers';
    els.kpiLayerSummary.textContent = `Across ${datasets.length} ${layerWord}`;
  } else {
    const activeDs = datasets.find((d) => String(d.dataset_id) === String(state.selectedDatasetId));
    els.kpiLayerSummary.textContent = activeDs ? `Layer: ${activeDs.dataset_name}` : '1 layer';
  }

  els.kpiGeometryMix.textContent = `${polyCount} ${polyCount === 1 ? 'Polygon' : 'Polygons'} · ${lineCount} ${lineCount === 1 ? 'Line' : 'Lines'} · ${pointCount} ${pointCount === 1 ? 'Point' : 'Points'}`;

  const total = features.length || 1;
  els.mixBarPoly.style.width = `${(polyCount / total) * 100}%`;
  els.mixBarLine.style.width = `${(lineCount / total) * 100}%`;
  els.mixBarPoint.style.width = `${(pointCount / total) * 100}%`;
}

function badgeClassForCategory(category) {
  if (category === 'polygon') return 'geom-badge geom-polygon';
  if (category === 'line') return 'geom-badge geom-line';
  return 'geom-badge geom-point';
}

function renderFeatureTable() {
  const activeBase = getActiveDatasetFeatures();
  const filtered = getFilteredFeatures();

  els.featuresTableBody.innerHTML = '';

  if (filtered.length === 0) {
    els.emptyTableState.classList.remove('hidden');
    if (activeBase.length === 0) {
      els.emptyTableTitle.textContent = 'No features found in this file';
      els.emptyTableDesc.textContent = 'This map layer does not contain any measurable features.';
      els.clearFiltersBtn.classList.add('hidden');
    } else {
      els.emptyTableTitle.textContent = 'No matching features';
      els.emptyTableDesc.textContent = 'Try adjusting your search or geometry filter.';
      els.clearFiltersBtn.classList.remove('hidden');
    }
    els.tableFooterMeta.textContent = `Showing 0 of ${activeBase.length} features`;
    return;
  }

  els.emptyTableState.classList.add('hidden');

  const fragment = document.createDocumentFragment();
  filtered.forEach((feat, idx) => {
    const tr = document.createElement('tr');
    tr.tabIndex = 0;
    if (state.selectedFeatureKey === feat.key) {
      tr.classList.add('is-selected');
    }

    // #
    const tdNum = document.createElement('td');
    tdNum.className = 'col-num cell-muted tabular';
    tdNum.textContent = String(idx + 1);

    // Feature Name
    const tdName = document.createElement('td');
    tdName.className = 'cell-primary';
    tdName.textContent = feat.displayName;

    // Geometry
    const tdGeom = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = badgeClassForCategory(feat.geomCategory);
    badge.textContent = friendlyGeometryLabel(feat.geometry_type);
    tdGeom.appendChild(badge);

    // Measurement
    const tdMeas = document.createElement('td');
    tdMeas.className = 'text-right tabular cell-strong';
    tdMeas.textContent = formatFeatureMeasurement(feat, state.areaUnit, state.distUnit);

    // Key Attributes
    const tdAttrs = document.createElement('td');
    tdAttrs.className = 'cell-muted cell-attrs';
    tdAttrs.textContent = feat.attrSummary;
    tdAttrs.title = feat.attrSummary !== '—' ? feat.attrSummary : '';

    // Chevron
    const tdChevron = document.createElement('td');
    tdChevron.className = 'col-chevron';
    tdChevron.innerHTML =
      '<span class="row-chevron" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg></span>';

    tr.append(tdNum, tdName, tdGeom, tdMeas, tdAttrs, tdChevron);

    tr.addEventListener('click', () => selectFeature(feat));
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectFeature(feat);
      }
    });

    fragment.appendChild(tr);
  });

  els.featuresTableBody.appendChild(fragment);
  els.tableFooterMeta.textContent =
    filtered.length === activeBase.length
      ? `Showing ${filtered.length} ${filtered.length === 1 ? 'feature' : 'features'}`
      : `Showing ${filtered.length} of ${activeBase.length} features`;
}

function renderReport() {
  renderSummaryKpis();
  renderFeatureTable();

  if (state.selectedFeatureKey) {
    const selected = state.report?.allFeatures.find((f) => f.key === state.selectedFeatureKey);
    if (selected) {
      renderInspectorContent(selected);
    }
  }
}

/* ==========================================================================
   Attribute Inspector Drawer & Projection Disclosure
   ========================================================================== */

function selectFeature(feature) {
  state.selectedFeatureKey = feature.key;
  renderFeatureTable();
  renderInspectorContent(feature);
  openInspector();
}

function renderInspectorContent(feature) {
  els.inspectorTitle.textContent = feature.displayName;
  els.inspectorGeomBadge.className = badgeClassForCategory(feature.geomCategory);
  els.inspectorGeomBadge.textContent = friendlyGeometryLabel(feature.geometry_type);

  if (feature.measurement_type === 'AREA' && Number.isFinite(feature.measurement_value)) {
    els.inspectorMeasurementLabel.textContent = 'Measured Area';
    els.inspectorMeasurementValue.textContent = formatArea(feature.measurement_value, state.areaUnit);
  } else if (feature.measurement_type === 'LENGTH' && Number.isFinite(feature.measurement_value)) {
    els.inspectorMeasurementLabel.textContent = 'Measured Distance';
    els.inspectorMeasurementValue.textContent = formatDistance(feature.measurement_value, state.distUnit);
  } else {
    els.inspectorMeasurementLabel.textContent = 'Location Feature';
    els.inspectorMeasurementValue.textContent = 'Point geometry';
  }

  // Attributes list
  els.inspectorRows.innerHTML = '';
  const entries =
    feature.properties && typeof feature.properties === 'object'
      ? Object.entries(feature.properties).filter(
          ([, v]) => v !== null && v !== undefined && String(v).trim() !== ''
        )
      : [];

  if (entries.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'inspector-empty-attrs';
    empty.textContent = 'No additional attributes recorded for this feature.';
    els.inspectorRows.appendChild(empty);
  } else {
    entries.forEach(([key, value]) => {
      const row = document.createElement('div');
      row.className = 'inspector-row';

      const kSpan = document.createElement('span');
      kSpan.className = 'inspector-key';
      kSpan.textContent = formatPropertyKey(key);

      const vSpan = document.createElement('span');
      vSpan.className = 'inspector-val';
      vSpan.textContent = typeof value === 'object' ? JSON.stringify(value) : String(value);

      row.append(kSpan, vSpan);
      els.inspectorRows.appendChild(row);
    });
  }

  // Secondary projection disclosure metadata (hidden until user expands)
  els.projLayer.textContent = feature.datasetName || '—';
  els.projSourceCrs.textContent = feature.datasetCrs || '—';
  els.projTargetCrs.textContent = feature.projected_crs || '—';
}

function openInspector() {
  els.inspectorPanel.classList.remove('hidden');
  els.inspectorBackdrop.classList.remove('hidden');
  els.reportWorkspaceGrid.classList.add('has-inspector');
}

function closeInspector() {
  state.selectedFeatureKey = null;
  els.inspectorPanel.classList.add('hidden');
  els.inspectorBackdrop.classList.add('hidden');
  els.reportWorkspaceGrid.classList.remove('has-inspector');

  // Always reset secondary disclosure to collapsed
  els.projectionToggle.setAttribute('aria-expanded', 'false');
  els.projectionContent.classList.add('hidden');
  renderFeatureTable();
}

/* ==========================================================================
   Segmented Control Helpers & Event Wiring
   ========================================================================== */

function syncSegmentedActive(selector, datasetKey, activeValue) {
  document.querySelectorAll(selector).forEach((btn) => {
    const isMatch = btn.dataset[datasetKey] === activeValue;
    btn.classList.toggle('is-active', isMatch);
    btn.setAttribute('aria-pressed', String(isMatch));
  });
}

function initEventListeners() {
  // Navigation & CTA transitions
  els.brandHomeLink.addEventListener('click', (e) => {
    e.preventDefault();
    goToLanding();
  });

  [els.navLaunchBtn, els.heroLaunchBtn, els.bottomLaunchBtn].forEach((btn) => {
    btn.addEventListener('click', () => goToUpload());
  });

  els.navBackOverviewBtn.addEventListener('click', () => goToLanding());
  els.navNewMeasurementBtn.addEventListener('click', () => goToUpload());
  els.navMeasureAnotherBtn.addEventListener('click', () => goToUpload());
  els.mobileMeasureAnotherBtn.addEventListener('click', () => goToUpload());
  els.processingCancelBtn.addEventListener('click', () => goToUpload());
  els.errorTryAnotherBtn.addEventListener('click', () => goToUpload());

  // Export CSV
  const triggerCsvExport = () => {
    if (!state.report) return;
    const features = getFilteredFeatures();
    exportMeasurementsCsv({
      filename: state.activeFile?.name || 'geolint',
      features: features.length > 0 ? features : getActiveDatasetFeatures(),
      areaUnit: state.areaUnit,
      distUnit: state.distUnit,
    });
  };
  els.navExportCsvBtn.addEventListener('click', triggerCsvExport);
  els.mobileExportCsvBtn.addEventListener('click', triggerCsvExport);

  // Upload Dropzone
  els.chooseFileBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    els.fileInput.click();
  });

  els.dropzone.addEventListener('click', () => {
    els.fileInput.click();
  });

  els.dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      els.fileInput.click();
    }
  });

  els.dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.dropzone.classList.add('is-dragover');
  });

  els.dropzone.addEventListener('dragleave', () => {
    els.dropzone.classList.remove('is-dragover');
  });

  els.dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.dropzone.classList.remove('is-dragover');
    if (e.dataTransfer?.files?.length) {
      handleSelectedFile(e.dataTransfer.files[0]);
    }
  });

  els.fileInput.addEventListener('change', (e) => {
    if (e.target.files?.length) {
      handleSelectedFile(e.target.files[0]);
    }
  });

  els.uploadErrorDismiss.addEventListener('click', hideUploadError);

  // Unit switchers
  document.querySelectorAll('[data-area-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.areaUnit = btn.dataset.areaUnit;
      syncSegmentedActive('[data-area-unit]', 'areaUnit', state.areaUnit);
      renderReport();
    });
  });

  document.querySelectorAll('[data-dist-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.distUnit = btn.dataset.distUnit;
      syncSegmentedActive('[data-dist-unit]', 'distUnit', state.distUnit);
      renderReport();
    });
  });

  // Geometry filter
  document.querySelectorAll('[data-geom-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.geomFilter = btn.dataset.geomFilter;
      syncSegmentedActive('[data-geom-filter]', 'geomFilter', state.geomFilter);
      renderFeatureTable();
    });
  });

  // Search input
  els.featureSearch.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderFeatureTable();
  });

  els.clearFiltersBtn.addEventListener('click', () => {
    state.geomFilter = 'all';
    state.searchQuery = '';
    els.featureSearch.value = '';
    syncSegmentedActive('[data-geom-filter]', 'geomFilter', 'all');
    renderFeatureTable();
  });

  // Attribute Inspector
  els.inspectorCloseBtn.addEventListener('click', closeInspector);
  els.inspectorBackdrop.addEventListener('click', closeInspector);

  els.projectionToggle.addEventListener('click', () => {
    const expanded = els.projectionToggle.getAttribute('aria-expanded') === 'true';
    els.projectionToggle.setAttribute('aria-expanded', String(!expanded));
    els.projectionContent.classList.toggle('hidden', expanded);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.inspectorPanel.classList.contains('hidden')) {
      closeInspector();
    }
  });
}

initEventListeners();
switchView('landing');

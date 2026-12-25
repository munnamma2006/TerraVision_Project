import './style.css'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createBuildingVisualization } from './building-visualization.js'
import { constructionStages } from './construction-stages.js'

const API_BASE = 'http://127.0.0.1:5000'

document.querySelector('#app').innerHTML = `
  <main class="app-shell">
    <header class="topbar">
      <div>
        <p class="eyebrow">GEOSPATIAL DECISION SUPPORT</p>
        <h1>TERRAVISION</h1>
      </div>
      <div id="status" class="status">Loading terrain...</div>
    </header>

    <nav class="mode-switch" aria-label="Infrastructure planning mode">
      <button id="mode-road" class="mode-choice active" type="button" aria-pressed="true">
        <span>01</span> Road construction
      </button>
      <button id="mode-building" class="mode-choice" type="button" aria-pressed="false">
        <span>02</span> Building construction
      </button>
    </nav>

    <section class="dashboard">
      <aside class="left-panel panel">
        <section>
          <h2>Terrain input</h2>
          <label class="file-drop" for="terrain-file">
            <span>Upload heightmap</span>
            <small>PNG or JPEG, up to 10 MB</small>
            <input type="file" id="terrain-file" accept=".png,.jpg,.jpeg" />
          </label>
          <button id="upload-button" class="primary-button">Process terrain</button>
          <button id="reset-button" class="secondary-button">Load synthetic terrain</button>
        </section>

        <section class="form-section road-only">
          <h2>Environmental inputs</h2>
          <label>Location name<input id="location" type="text" placeholder="Optional"></label>
          <div class="field-grid">
            <label>Latitude<input id="latitude" type="number" step="0.0001"></label>
            <label>Longitude<input id="longitude" type="number" step="0.0001"></label>
          </div>
          <label>Preferred maximum road gradient (%)
            <input id="preferred-max-gradient" type="number" min="1" max="100" placeholder="12">
          </label>
        </section>

        <section class="form-section building-only" hidden>
          <h2>Conceptual building inputs</h2>
          <label>Building type
            <select id="building-type">
              <option>Residential</option><option>Commercial</option><option>Industrial</option>
            </select>
          </label>
          <div class="field-grid">
            <label>Floors<input id="building-floors" type="number" min="1" max="100" value="2"></label>
            <label>Orientation
              <select id="building-orientation">
                <option value="north">North</option><option value="south">South</option>
                <option value="east">East</option><option value="west">West</option>
              </select>
            </label>
          </div>
          <div class="field-grid">
            <label>Footprint length (m)<input id="footprint-length" type="number" min="0.1" step="0.1" placeholder="Optional"></label>
            <label>Footprint width (m)<input id="footprint-width" type="number" min="0.1" step="0.1" placeholder="Optional"></label>
          </div>
          <small class="input-note">Dimensions are user-provided. Terrain scale and north are not available from an unreferenced image.</small>
        </section>

        <details class="form-section road-only">
          <summary>Soil and climate</summary>
          <label>Soil type
            <select id="soil-type">
              <option value="">Unknown / not provided</option>
              <option>Clay</option><option>Sandy</option><option>Silty</option>
              <option>Rocky</option><option>Loamy</option>
            </select>
          </label>
          <label>Soil bearing capacity (kN/m²)<input id="bearing" type="number" min="0"></label>
          <label>Annual rainfall (mm)<input id="rainfall" type="number" min="0"></label>
          <label>Drainage
            <select id="drainage"><option value="">Unknown</option><option>Good</option><option>Moderate</option><option>Poor</option></select>
          </label>
          <label>Flood risk
            <select id="flood-risk"><option value="">Unknown</option><option>Low</option><option>Medium</option><option>High</option></select>
          </label>
          <label>Erosion susceptibility
            <select id="erosion"><option value="">Unknown</option><option>Low</option><option>Medium</option><option>High</option></select>
          </label>
        </details>
        <button id="analyze-button" class="primary-button">Run road assessment</button>
      </aside>

      <section class="center-panel panel">
        <div class="visual-heading">
          <div>
            <h2 id="viewport-title">Road terrain explorer</h2>
            <p id="data-badge" class="data-badge">Synthetic terrain</p>
          </div>
          <div class="layer-controls road-only" role="group" aria-label="Terrain visualization layer">
            <button class="layer active" data-mode="elevation">Elevation</button>
            <button class="layer" data-mode="slope">Slope</button>
            <button class="layer" data-mode="obstacle">Obstacles</button>
            <button class="layer" data-mode="suitability">Suitability</button>
          </div>
        </div>
        <div id="terrain-view" aria-label="Interactive 3D terrain visualization"></div>
        <div id="building-view" aria-label="Interactive conceptual 4D building construction visualization" hidden></div>
        <div id="terrain-legend" class="legend">
          <span id="legend-min">Low</span>
          <div id="legend-gradient"></div>
          <span id="legend-max">High</span>
        </div>
        <section class="construction-timeline building-only" hidden aria-label="Construction timeline">
          <div class="timeline-heading">
            <div><strong id="stage-title">Stage 1 · Original terrain</strong><p id="stage-description"></p></div>
            <span id="construction-progress">0%</span>
          </div>
          <input id="construction-slider" type="range" min="0" max="4" step="0.01" value="0" aria-label="Construction timeline">
          <div class="stage-selector" role="group" aria-label="Select construction stage">
            ${constructionStages.map((stage, index) => `
              <button class="stage-choice${index === 0 ? ' active' : ''}" type="button" data-stage="${index}" aria-label="Stage ${index + 1}: ${stage.name}">${index + 1}</button>
            `).join('')}
          </div>
          <div class="timeline-controls">
            <button id="previous-stage" class="secondary-button" type="button" aria-label="Previous stage">← Previous</button>
            <button id="play-timeline" class="primary-button" type="button">Play</button>
            <button id="next-stage" class="secondary-button" type="button" aria-label="Next stage">Next →</button>
          </div>
          <small>Conceptual visualization only; not a structural design or construction schedule.</small>
        </section>
      </section>

      <aside class="right-panel panel">
        <section>
          <h2>Terrain metrics</h2>
          <div class="metric-grid">
            <article><span>Min elevation</span><strong id="metric-min">—</strong></article>
            <article><span>Max elevation</span><strong id="metric-max">—</strong></article>
            <article><span>Mean slope</span><strong id="metric-slope">—</strong></article>
            <article><span>Obstacles</span><strong id="metric-obstacles">—</strong></article>
            <article><span>Mean roughness</span><strong id="metric-roughness">—</strong></article>
            <article><span>Elevation variation</span><strong id="metric-variation">—</strong></article>
          </div>
        </section>
        <section class="suitability-card">
          <div class="section-heading"><h2>Suitability</h2><span id="score-badge" class="score-badge">Pending</span></div>
          <h3 id="classification">No assessment run</h3>
          <p id="assessment-note">Enter available information and run the preliminary assessment.</p>
          <div id="risk-list" class="risk-list"></div>
        </section>
        <section id="building-report" class="building-only" hidden>
          <div class="section-heading"><h2>Building site report</h2><button id="download-report" class="text-button" type="button">Download</button></div>
          <h3 id="building-classification">Run the preliminary assessment</h3>
          <p id="building-score" class="report-score"></p>
          <h4>Why this location</h4><ul id="building-reasons" class="report-list"></ul>
          <h4>Terrain analysis statistics</h4><p id="building-statistics" class="report-copy"></p>
          <h4>Transparent scoring criteria</h4><ul id="building-scoring" class="report-list"></ul>
          <h4>Potential challenges</h4><ul id="building-challenges" class="report-list"></ul>
          <h4>Site preparation</h4>
          <p id="building-earthwork" class="report-copy"></p>
          <h4>Drainage</h4><ul id="building-drainage" class="report-list"></ul>
          <h4>Foundation-related concerns</h4><ul id="building-foundation" class="report-list"></ul>
          <h4>Recommendations</h4><ul id="building-recommendations" class="report-list"></ul>
          <h4>Data unavailable</h4><ul id="building-missing" class="report-list warning-list"></ul>
          <p id="building-limitations" class="report-copy"></p>
        </section>
      </aside>
    </section>

    <section class="bottom-panel panel road-only">
      <div class="profile-panel">
        <h2>Elevation profile</h2>
        <svg id="profile-chart" viewBox="0 0 800 150" preserveAspectRatio="none"></svg>
      </div>
      <div class="route-panel">
        <div class="section-heading">
          <h2>Route alternatives</h2>
          <button id="route-button" class="secondary-button">Compare routes</button>
        </div>
        <div id="route-results" class="route-results">
          <p>Generate a route comparison to visualize shortest and risk-aware alternatives.</p>
        </div>
      </div>
    </section>
  </main>
`

const container = document.querySelector('#terrain-view')
const buildingContainer = document.querySelector('#building-view')
const status = document.querySelector('#status')
const fileInput = document.querySelector('#terrain-file')
const uploadButton = document.querySelector('#upload-button')

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x09111d)
const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 1000)
camera.position.set(13, 13, 17)

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
container.appendChild(renderer.domElement)

const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true
controls.target.set(0, 1, 0)

scene.add(new THREE.HemisphereLight(0xb8d8ea, 0x1b2633, 1.5))
const sunlight = new THREE.DirectionalLight(0xffe4bd, 2.2)
sunlight.position.set(-12, 22, 10)
scene.add(sunlight)

const terrainGroup = new THREE.Group()
scene.add(terrainGroup)
let currentTerrain = null
let terrainMesh = null
let obstacleMesh = null
let routeLines = []
let currentMode = 'elevation'
let routeAlternatives = []
let projectMode = 'road'
let buildingAssessment = null
let buildingVisualization = null
let timelineTimer = null

function setStatus(message, isError = false) {
  status.textContent = message
  status.classList.toggle('error', isError)
}

function clearGroup() {
  while (terrainGroup.children.length) {
    const object = terrainGroup.children.pop()
    object.geometry?.dispose()
    if (Array.isArray(object.material)) object.material.forEach(material => material.dispose())
    else object.material?.dispose()
  }
  terrainMesh = null
  obstacleMesh = null
  routeLines = []
}

function colorRamp(value, mode) {
  const v = THREE.MathUtils.clamp(value, 0, 1)
  if (mode === 'slope') return new THREE.Color().setHSL(0.16 - v * 0.16, 0.78, 0.32 + v * 0.28)
  if (mode === 'obstacle') return v > 0.65 ? new THREE.Color(0xe05252) : new THREE.Color(0x263c4f)
  if (mode === 'suitability') {
    if (v < 0.45) return new THREE.Color(0xc94c4c)
    if (v < 0.70) return new THREE.Color(0xe0b64f)
    return new THREE.Color(0x58b68a)
  }
  const stops = [
    [0.00, 0x183044], [0.25, 0x35657a], [0.50, 0x718b83],
    [0.72, 0xb0a27b], [0.88, 0xd6c99f], [1.00, 0xf1ead6],
  ]
  let low = stops[0]
  let high = stops[stops.length - 1]
  for (let i = 0; i < stops.length - 1; i++) {
    if (v >= stops[i][0] && v <= stops[i + 1][0]) {
      low = stops[i]; high = stops[i + 1]; break
    }
  }
  return new THREE.Color(low[1]).lerp(new THREE.Color(high[1]), (v - low[0]) / (high[0] - low[0] || 1))
}

function renderTerrain(data, preserveRoutes = false) {
  clearGroup()
  if (!preserveRoutes) {
    routeAlternatives = []
    document.querySelector('#route-results').innerHTML =
      '<p>Generate a route comparison to visualize shortest and risk-aware alternatives.</p>'
  }
  const width = data.width
  const height = data.height
  const elevation = data.elevation
  if (!width || !height || elevation?.length !== height || elevation.some(row => row.length !== width)) {
    throw new Error('Invalid terrain elevation data')
  }
  currentTerrain = data

  const positions = []
  const colors = []
  const indices = []
  const spacing = 0.25
  const verticalScale = 5
  const elevations = elevation.flat()
  const min = Math.min(...elevations)
  const max = Math.max(...elevations)
  const slopes = data.slope_percent || data.slope?.map(row => row.map(v => v * 100))

  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const normalized = (elevation[row][col] - min) / (max - min || 1)
      positions.push((col - (width - 1) / 2) * spacing, normalized * verticalScale, (row - (height - 1) / 2) * spacing)
      const slopeValue = slopes ? Math.min((slopes[row][col] || 0) / 60, 1) : normalized
      const roughness = data.roughness?.[row]?.[col] || 0
      const obstaclePenalty = data.obstacles?.[row]?.[col] ? 0.2 : 0
      const suitability = THREE.MathUtils.clamp(
        1 - Math.min(slopeValue, 1) * 0.55 - Math.min(roughness / 0.1, 1) * 0.25 - obstaclePenalty,
        0,
        1,
      )
      const value = currentMode === 'slope' ? slopeValue : currentMode === 'suitability' ? suitability : normalized
      const color = colorRamp(value, currentMode)
      colors.push(color.r, color.g, color.b)
    }
  }
  for (let row = 0; row < height - 1; row++) {
    for (let col = 0; col < width - 1; col++) {
      const a = row * width + col
      const b = a + 1
      const c = a + width
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.88, metalness: 0.05 })
  terrainMesh = new THREE.Mesh(geometry, material)
  terrainGroup.add(terrainMesh)

  const grid = new THREE.GridHelper(Math.max(width, height) * spacing, width > height ? width : height, 0x456274, 0x26394a)
  grid.position.y = -0.05
  grid.material.transparent = true
  grid.material.opacity = 0.32
  terrainGroup.add(grid)

  addObstacles(data, min, max, spacing, verticalScale)
  const terrainSize = Math.max(width, height) * spacing
  camera.position.set(terrainSize * 0.8, terrainSize * 0.75, terrainSize * 1.1)
  controls.target.set(0, verticalScale * 0.2, 0)
  controls.update()
  updateMetrics(data)
  updateProfile(data)
  document.querySelector('#data-badge').textContent =
    data.data_type === 'synthetic' ? 'Synthetic terrain' :
    data.data_type === 'image-derived-relative' ? 'Image-derived relative terrain' :
    data.data_type === 'actual-dem' ? 'Actual elevation data' : data.data_type
  if (preserveRoutes && routeAlternatives.length) drawRoutes(routeAlternatives)
  setStatus(`${data.width} × ${data.height} terrain loaded`)
}

function addObstacles(data, min, max, spacing, verticalScale) {
  const height = data.height
  const width = data.width
  const obstacleCount = data.statistics?.obstacle_count || 0
  if (!data.obstacles) return
  const geometry = new THREE.BoxGeometry(spacing * 0.58, 0.22, spacing * 0.58)
  const material = new THREE.MeshStandardMaterial({ color: 0xe05252, roughness: 0.7 })
  obstacleMesh = new THREE.InstancedMesh(geometry, material, obstacleCount || 1)
  const dummy = new THREE.Object3D()
  let count = 0
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      if (data.obstacles[row][col]) {
        const normalized = (data.elevation[row][col] - min) / (max - min || 1)
        dummy.position.set((col - (width - 1) / 2) * spacing, normalized * verticalScale + 0.16, (row - (height - 1) / 2) * spacing)
        dummy.updateMatrix()
        obstacleMesh.setMatrixAt(count++, dummy.matrix)
      }
    }
  }
  obstacleMesh.count = count
  obstacleMesh.visible = currentMode === 'obstacle'
  terrainGroup.add(obstacleMesh)
}

function updateMetrics(data) {
  const stats = data.statistics
  document.querySelector('#metric-min').textContent = data.data_type === 'synthetic' ? stats.minimum.toFixed(3) : `${stats.minimum.toFixed(3)} rel.`
  document.querySelector('#metric-max').textContent = data.data_type === 'synthetic' ? stats.maximum.toFixed(3) : `${stats.maximum.toFixed(3)} rel.`
  document.querySelector('#metric-slope').textContent = `${stats.mean_slope_percent.toFixed(1)}%`
  document.querySelector('#metric-obstacles').textContent = stats.obstacle_count
  document.querySelector('#metric-roughness').textContent =
    stats.mean_roughness === undefined ? '—' : stats.mean_roughness.toFixed(3)
  document.querySelector('#metric-variation').textContent =
    stats.elevation_variation === undefined ? '—' : stats.elevation_variation.toFixed(3)
}

function updateProfile(data) {
  const chart = document.querySelector('#profile-chart')
  const row = Math.floor(data.height / 2)
  const values = data.elevation[row]
  const min = Math.min(...values)
  const max = Math.max(...values)
  const points = values.map((value, index) => {
    const x = values.length === 1 ? 0 : index / (values.length - 1) * 800
    const y = 130 - ((value - min) / (max - min || 1)) * 110
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
  chart.innerHTML = `<polyline fill="none" stroke="#69b3d0" stroke-width="3" points="${points}"/><line x1="0" y1="140" x2="800" y2="140" stroke="#34485a"/>`
}

async function fetchJson(url, options) {
  const response = await fetch(url, options)
  const data = await response.json()
  if (!response.ok) throw new Error(data.message || 'Request failed')
  return data
}

async function loadTerrain(url = `${API_BASE}/api/terrain`) {
  try {
    setStatus('Loading terrain...')
    const data = await fetchJson(url)
    renderTerrain(data)
    if (projectMode === 'building') await assessBuilding()
  } catch (error) {
    console.error(error)
    setStatus(error.message, true)
  }
}

async function uploadTerrain() {
  const file = fileInput.files[0]
  if (!file) return setStatus('Please select a PNG or JPEG first', true)
  if (!['image/png', 'image/jpeg'].includes(file.type)) return setStatus('Please select a PNG or JPEG image', true)
  if (!file.size) return setStatus('The selected file is empty', true)
  if (file.size > 10 * 1024 * 1024) return setStatus('File exceeds the 10 MB upload limit', true)
  const form = new FormData()
  form.append('file', file)
  uploadButton.disabled = true
  try {
    setStatus('Processing uploaded terrain...')
    const uploadEndpoint = projectMode === 'building'
      ? `${API_BASE}/api/building/terrain/upload`
      : `${API_BASE}/api/terrain/upload`
    const data = await fetchJson(uploadEndpoint, { method: 'POST', body: form })
    renderTerrain(data)
    buildingAssessment = null
    if (projectMode === 'building') await assessBuilding()
  } catch (error) {
    console.error(error)
    setStatus(error.message, true)
  } finally {
    uploadButton.disabled = false
  }
}

function environmentPayload() {
  const value = id => document.querySelector(id).value
  return {
    location_name: value('#location') || null,
    latitude: value('#latitude') ? Number(value('#latitude')) : null,
    longitude: value('#longitude') ? Number(value('#longitude')) : null,
    preferred_max_gradient: value('#preferred-max-gradient') ? Number(value('#preferred-max-gradient')) : null,
    soil_type: value('#soil-type') || null,
    soil_bearing_capacity: value('#bearing') ? Number(value('#bearing')) : null,
    rainfall: value('#rainfall') ? Number(value('#rainfall')) : null,
    drainage: value('#drainage') || null,
    flood_risk: value('#flood-risk') || null,
    erosion_susceptibility: value('#erosion') || null,
  }
}

function buildingDesignPayload() {
  const value = id => document.querySelector(id).value
  return {
    building_type: value('#building-type'),
    floors: Number(value('#building-floors')),
    footprint_length: value('#footprint-length') ? Number(value('#footprint-length')) : null,
    footprint_width: value('#footprint-width') ? Number(value('#footprint-width')) : null,
    orientation: value('#building-orientation'),
  }
}

async function assess() {
  if (!currentTerrain) return setStatus('Terrain is not ready', true)
  try {
    setStatus('Running preliminary assessment...')
    const result = await fetchJson(`${API_BASE}/api/suitability`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ terrain: currentTerrain, environment: environmentPayload() }),
    })
    document.querySelector('#classification').textContent = result.classification
    document.querySelector('#score-badge').textContent =
      result.overall_score === null ? 'Limited data' : `${result.overall_score}/100`
    document.querySelector('#assessment-note').textContent = result.limitations
    const risks = result.risk_factors.length
      ? result.risk_factors.map(item => `<span>• ${item}</span>`).join('')
      : '<span>• No major terrain risks identified from available derived data.</span>'
    document.querySelector('#risk-list').innerHTML = risks
    setStatus('Preliminary assessment complete')
  } catch (error) {
    console.error(error)
    setStatus(error.message, true)
  }
}

function fillList(selector, items) {
  const list = document.querySelector(selector)
  list.replaceChildren(...items.map(item => {
    const entry = document.createElement('li')
    entry.textContent = item
    return entry
  }))
}

function refreshBuildingVisualization() {
  if (projectMode !== 'building' || !currentTerrain || !buildingAssessment) return
  const data = {
    terrain: currentTerrain,
    analysis: buildingAssessment,
    design: buildingDesignPayload(),
  }
  if (!buildingVisualization) {
    buildingVisualization = createBuildingVisualization(buildingContainer, data)
  } else {
    buildingVisualization.setData(data)
  }
  buildingVisualization.setStage(Number(document.querySelector('#construction-slider').value))
}

function renderBuildingReport(result) {
  document.querySelector('#building-classification').textContent =
    `${result.classification} · ${result.risk_classification} terrain risk`
  document.querySelector('#building-score').textContent = `Preliminary terrain score: ${result.overall_score}/100`
  document.querySelector('#classification').textContent = result.classification
  document.querySelector('#score-badge').textContent = `${result.overall_score}/100`
  document.querySelector('#assessment-note').textContent = result.limitations
  fillList('#building-reasons', result.reasons)
  fillList('#building-scoring', result.scoring_criteria.map(item =>
    `${item.factor} (${item.weight_percent}%): ${item.score}/100 — ${item.description}`,
  ))
  fillList('#building-challenges', result.challenges)
  fillList('#building-drainage', result.drainage_considerations)
  fillList('#building-foundation', result.foundation_concerns)
  fillList('#building-recommendations', result.recommendations)
  fillList('#building-missing', result.missing_data)
  document.querySelector('#building-limitations').textContent = result.limitations
  const stats = result.statistics
  document.querySelector('#building-statistics').textContent =
    `Candidate slope: mean ${stats.candidate_mean_slope_percent.toFixed(2)}%, max ${stats.candidate_max_slope_percent.toFixed(2)}%; ` +
    `local elevation range: ${stats.candidate_elevation_variation.toFixed(3)} relative units; ` +
    `surface roughness: ${stats.candidate_mean_roughness.toFixed(3)} relative units; ` +
    `whole terrain range: ${stats.whole_terrain_elevation_variation.toFixed(3)} relative units.`
  const area = result.design.footprint_area_m2
  const dimensions = area === null
    ? 'Building footprint area: Data unavailable – provide both dimensions.'
    : `User-provided footprint: ${result.design.footprint_length} m × ${result.design.footprint_width} m = ${area.toFixed(1)} m².`
  document.querySelector('#building-earthwork').textContent =
    `${result.design.building_type}, ${result.design.floors} floor(s), preferred ${result.design.orientation} orientation. ` +
    `${dimensions} Candidate platform: row ${result.candidate_platform.row}, column ${result.candidate_platform.col} on the relative grid. ` +
    `Relative cut: ${stats.relative_excavation_grid_units.toFixed(2)} elevation-cell units ` +
    `(${stats.excavation_area_percent.toFixed(1)}% of candidate cells); ` +
    `relative fill: ${stats.relative_filling_grid_units.toFixed(2)} elevation-cell units ` +
    `(${stats.filling_area_percent.toFixed(1)}% of candidate cells). ` +
    'Physical excavation/fill areas and volumes are unavailable without a surveyed terrain scale.'
  document.querySelector('#risk-list').replaceChildren(
    ...result.challenges.map(item => {
      const entry = document.createElement('span')
      entry.textContent = `• ${item}`
      return entry
    }),
  )
  refreshBuildingVisualization()
}

async function assessBuilding() {
  if (!currentTerrain) return setStatus('Terrain is not ready', true)
  try {
    setStatus('Assessing building-site terrain...')
    const result = await fetchJson(`${API_BASE}/api/building/analysis`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ terrain: currentTerrain, design: buildingDesignPayload() }),
    })
    buildingAssessment = result
    if (projectMode !== 'building') return
    renderBuildingReport(result)
    setStatus('Preliminary building assessment complete')
  } catch (error) {
    console.error(error)
    setStatus(error.message, true)
  }
}

function updateTimeline(value) {
  const slider = document.querySelector('#construction-slider')
  const progress = THREE.MathUtils.clamp(Number(value), 0, 4)
  slider.value = String(progress)
  const stageIndex = Math.min(4, Math.floor(progress + 0.0001))
  const stage = constructionStages[stageIndex]
  document.querySelector('#stage-title').textContent = `Stage ${stageIndex + 1} · ${stage.name}`
  document.querySelector('#stage-description').textContent = stage.description
  document.querySelector('#construction-progress').textContent = `${Math.round(progress / 4 * 100)}%`
  document.querySelectorAll('.stage-choice').forEach(button => {
    const active = Number(button.dataset.stage) === stageIndex
    button.classList.toggle('active', active)
    button.setAttribute('aria-pressed', String(active))
  })
  buildingVisualization?.setStage(progress)
}

function stopTimeline() {
  if (timelineTimer) window.clearInterval(timelineTimer)
  timelineTimer = null
  document.querySelector('#play-timeline').textContent = 'Play'
}

function setProjectMode(mode) {
  projectMode = mode
  const isBuilding = mode === 'building'
  document.querySelectorAll('.mode-choice').forEach(button => {
    const active = button.id === `mode-${mode}`
    button.classList.toggle('active', active)
    button.setAttribute('aria-pressed', String(active))
  })
  document.querySelectorAll('.road-only').forEach(element => { element.hidden = isBuilding })
  document.querySelectorAll('.building-only').forEach(element => { element.hidden = !isBuilding })
  document.querySelector('#terrain-view').hidden = isBuilding
  buildingContainer.hidden = !isBuilding
  document.querySelector('#viewport-title').textContent = isBuilding ? 'Building site & construction timeline' : 'Road terrain explorer'
  document.querySelector('.center-panel').classList.toggle('building-mode', isBuilding)
  document.querySelector('#analyze-button').textContent = isBuilding ? 'Run building assessment' : 'Run road assessment'
  document.querySelector('#upload-button').textContent = isBuilding ? 'Process building terrain' : 'Process terrain'
  document.querySelector('#terrain-legend').classList.toggle('slope-legend', isBuilding)
  document.querySelector('#legend-min').textContent = isBuilding ? 'Low slope' : 'Low'
  document.querySelector('#legend-max').textContent = isBuilding ? 'High slope' : 'High'
  stopTimeline()
  if (isBuilding) {
    document.querySelector('#data-badge').textContent = currentTerrain
      ? 'Relative terrain · conceptual construction model'
      : 'Upload or load terrain to begin'
    if (currentTerrain) assessBuilding()
  } else {
    if (buildingVisualization) buildingVisualization.dispose()
    buildingVisualization = null
    buildingContainer.replaceChildren()
  }
}

function downloadBuildingReport() {
  if (!buildingAssessment) return setStatus('Run the building assessment before downloading a report', true)
  const report = [
    'TERRAVISION — PRELIMINARY BUILDING SITE TERRAIN REPORT',
    `Assessment: ${buildingAssessment.classification} (${buildingAssessment.overall_score}/100)`,
    `Terrain risk classification: ${buildingAssessment.risk_classification}`,
    '',
    `Terrain statistics: ${JSON.stringify(buildingAssessment.statistics, null, 2)}`,
    '',
    `Design inputs: ${JSON.stringify(buildingAssessment.design, null, 2)}`,
    '',
    'Scoring criteria:',
    ...buildingAssessment.scoring_criteria.map(item =>
      `- ${item.factor} (${item.weight_percent}%): ${item.score}/100 — ${item.description}`,
    ),
    '',
    'Reasons:',
    ...buildingAssessment.reasons.map(item => `- ${item}`),
    '',
    'Potential challenges:',
    ...buildingAssessment.challenges.map(item => `- ${item}`),
    '',
    'Drainage considerations:',
    ...buildingAssessment.drainage_considerations.map(item => `- ${item}`),
    '',
    'Foundation-related concerns:',
    ...buildingAssessment.foundation_concerns.map(item => `- ${item}`),
    '',
    'Recommendations:',
    ...buildingAssessment.recommendations.map(item => `- ${item}`),
    '',
    'Missing data:',
    ...buildingAssessment.missing_data.map(item => `- ${item}`),
    '',
    buildingAssessment.limitations,
  ].join('\n')
  const url = URL.createObjectURL(new Blob([report], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'terravision-building-terrain-report.txt'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function compareRoutes() {
  if (!currentTerrain) return setStatus('Terrain is not ready', true)
  try {
    setStatus('Comparing route alternatives...')
    const result = await fetchJson(`${API_BASE}/api/routes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ terrain: currentTerrain }),
    })
    const recommendation = result.recommendation
      ? `<p class="route-recommendation"><strong>Preliminary recommendation:</strong> ${result.recommendation.kind === 'shortest-distance' ? 'Shortest-distance route' : 'Terrain-risk-aware route'}. ${result.recommendation.reason}</p>`
      : ''
    const earthworkNote = `<p class="route-note">${result.earthwork_assumptions}<br>${result.drainage_note}</p>`
    document.querySelector('#route-results').innerHTML = recommendation + result.alternatives.map(route => `
      <article class="route-card">
        <h3>${route.kind === 'shortest-distance' ? 'Shortest-distance route' : 'Terrain-risk-aware route'}</h3>
        <p><strong>${route.distance}</strong> relative grid units</p>
        <p>Mean slope ${route.difficulty}% · Risk exposure ${route.risk_exposure}%</p>
        <p>Relative construction index ${route.relative_cost}</p>
        <p>Relative cut/fill indices: ${route.earthwork.cut_grid_cell_units} / ${route.earthwork.fill_grid_cell_units}</p>
      </article>
    `).join('') + earthworkNote
    routeAlternatives = result.alternatives
    drawRoutes(result.alternatives)
    setStatus('Route alternatives generated')
  } catch (error) {
    console.error(error)
    setStatus(error.message, true)
  }
}

function drawRoutes(routes) {
  routeLines.forEach(line => terrainGroup.remove(line))
  routeLines = []
  const data = currentTerrain
  const spacing = 0.25
  const verticalScale = 5
  const elevations = data.elevation.flat()
  const min = Math.min(...elevations)
  const max = Math.max(...elevations)
  routes.forEach((route, routeIndex) => {
    if (!route.points.length) return
    const points = route.points.map(point => {
      const elevation = data.elevation[point.row][point.col]
      const normalized = (elevation - min) / (max - min || 1)
      return new THREE.Vector3(
        (point.col - (data.width - 1) / 2) * spacing,
        normalized * verticalScale + 0.24 + routeIndex * 0.12,
        (point.row - (data.height - 1) / 2) * spacing,
      )
    })
    const geometry = new THREE.BufferGeometry().setFromPoints(points)
    const material = new THREE.LineBasicMaterial({
      color: routeIndex === 0 ? 0x69b3d0 : 0xf1c75b,
      linewidth: 3,
    })
    const line = new THREE.Line(geometry, material)
    terrainGroup.add(line)
    routeLines.push(line)
  })
}

document.querySelector('#upload-button').addEventListener('click', uploadTerrain)
document.querySelector('#reset-button').addEventListener('click', () => loadTerrain())
document.querySelector('#analyze-button').addEventListener('click', () => {
  if (projectMode === 'building') assessBuilding()
  else assess()
})
document.querySelector('#route-button').addEventListener('click', compareRoutes)
document.querySelector('#mode-road').addEventListener('click', () => setProjectMode('road'))
document.querySelector('#mode-building').addEventListener('click', () => setProjectMode('building'))
document.querySelector('#download-report').addEventListener('click', downloadBuildingReport)
document.querySelector('#construction-slider').addEventListener('input', event => updateTimeline(event.target.value))
document.querySelectorAll('.stage-choice').forEach(button => {
  button.addEventListener('click', () => updateTimeline(button.dataset.stage))
})
document.querySelector('#previous-stage').addEventListener('click', () => {
  stopTimeline()
  updateTimeline(Math.max(0, Math.floor(Number(document.querySelector('#construction-slider').value)) - 1))
})
document.querySelector('#next-stage').addEventListener('click', () => {
  stopTimeline()
  updateTimeline(Math.min(4, Math.floor(Number(document.querySelector('#construction-slider').value) + 1)))
})
document.querySelector('#play-timeline').addEventListener('click', () => {
  if (timelineTimer) {
    stopTimeline()
    return
  }
  const slider = document.querySelector('#construction-slider')
  if (Number(slider.value) >= 4) updateTimeline(0)
  document.querySelector('#play-timeline').textContent = 'Pause'
  timelineTimer = window.setInterval(() => {
    const next = Number(slider.value) + 0.035
    updateTimeline(Math.min(next, 4))
    if (next >= 4) stopTimeline()
  }, 50)
})
document.querySelectorAll('#building-type, #building-floors, #footprint-length, #footprint-width, #building-orientation')
  .forEach(input => input.addEventListener('change', () => {
    if (projectMode === 'building' && buildingAssessment) refreshBuildingVisualization()
  }))

document.querySelectorAll('.layer').forEach(button => {
  button.addEventListener('click', () => {
    currentMode = button.dataset.mode
    document.querySelectorAll('.layer').forEach(item => item.classList.toggle('active', item === button))
    if (obstacleMesh) obstacleMesh.visible = currentMode === 'obstacle'
    if (currentTerrain) {
      renderTerrain(currentTerrain, true)
    }
  })
})

function resizeRenderer() {
  const width = container.clientWidth
  const height = container.clientHeight
  if (!width || !height) return
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  renderer.setSize(width, height)
}

window.addEventListener('resize', resizeRenderer)
function animate() {
  requestAnimationFrame(animate)
  controls.update()
  renderer.render(scene, camera)
}

resizeRenderer()
animate()
updateTimeline(0)
loadTerrain()

import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

const GRID_SPACING = 0.25
const TERRAIN_HEIGHT = 5

function smoothstep(value) {
  const t = THREE.MathUtils.clamp(value, 0, 1)
  return t * t * (3 - 2 * t)
}

function colorForSlope(slope) {
  if (slope < 5) return new THREE.Color(0x5c9b73)
  if (slope < 15) return new THREE.Color(0xc1aa59)
  return new THREE.Color(0xc16d59)
}

function disposeGroup(group) {
  group.traverse(object => {
    object.geometry?.dispose()
    if (Array.isArray(object.material)) object.material.forEach(material => material.dispose())
    else object.material?.dispose()
  })
  group.clear()
}

export function createBuildingVisualization(container, initialData) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x09111d)
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 2000)
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  container.replaceChildren(renderer.domElement)

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.target.set(0, 1, 0)
  scene.add(new THREE.HemisphereLight(0xb8d8ea, 0x1b2633, 1.7))
  const sunlight = new THREE.DirectionalLight(0xffe4bd, 2.4)
  sunlight.position.set(-12, 24, 10)
  scene.add(sunlight)

  const world = new THREE.Group()
  scene.add(world)
  let state = null
  let time = 0
  let targetTime = 0
  let frame = 0

  function addBox(parent, size, position, color, opacity = 1) {
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.78,
      metalness: 0.02,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
    })
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material)
    mesh.position.set(...position)
    parent.add(mesh)
    return mesh
  }

  function addTerrain(terrain) {
    const { width, height, elevation, slope_percent: slopes } = terrain
    const values = elevation.flat()
    const min = Math.min(...values)
    const max = Math.max(...values)
    const positions = []
    const colors = []
    const indices = []

    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const normalized = (elevation[row][col] - min) / (max - min || 1)
        positions.push(
          (col - (width - 1) / 2) * GRID_SPACING,
          normalized * TERRAIN_HEIGHT,
          (row - (height - 1) / 2) * GRID_SPACING,
        )
        const color = colorForSlope(slopes?.[row]?.[col] ?? 0)
        colors.push(color.r, color.g, color.b)
      }
    }

    for (let row = 0; row < height - 1; row++) {
      for (let col = 0; col < width - 1; col++) {
        const a = row * width + col
        indices.push(a, a + width, a + 1, a + 1, a + width, a + width + 1)
      }
    }

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    world.add(new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 }),
    ))

    const grid = new THREE.GridHelper(
      Math.max(width, height) * GRID_SPACING,
      Math.max(width, height),
      0x456274,
      0x26394a,
    )
    grid.position.y = -0.05
    grid.material.transparent = true
    grid.material.opacity = 0.3
    world.add(grid)
    return { min, max }
  }

  function buildWorld({ terrain, analysis, design }) {
    disposeGroup(world)
    if (!terrain || !analysis) return

    const { min, max } = addTerrain(terrain)
    const site = analysis.candidate_platform
    const bounds = {
      row: site.row,
      col: site.col,
      rows: site.rows,
      cols: site.cols,
    }
    const platformWidth = Math.max(GRID_SPACING * 2, bounds.cols * GRID_SPACING)
    const platformDepth = Math.max(GRID_SPACING * 2, bounds.rows * GRID_SPACING)
    const centerColumn = bounds.col + (bounds.cols - 1) / 2
    const centerRow = bounds.row + (bounds.rows - 1) / 2
    const centerX = (centerColumn - (terrain.width - 1) / 2) * GRID_SPACING
    const centerZ = (centerRow - (terrain.height - 1) / 2) * GRID_SPACING
    const platformY = ((site.elevation - min) / (max - min || 1)) * TERRAIN_HEIGHT
    const proposed = new THREE.Group()
    world.add(proposed)

    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(platformWidth, 0.08, platformDepth)),
      new THREE.LineBasicMaterial({ color: 0x75d4c0, transparent: true, opacity: 0.95 }),
    )
    outline.position.set(centerX, platformY + 0.05, centerZ)
    proposed.add(outline)

    const prepared = new THREE.Group()
    world.add(prepared)
    const pad = addBox(
      prepared,
      [platformWidth, 0.08, platformDepth],
      [centerX, platformY + 0.025, centerZ],
      0x4abca0,
      0.62,
    )
    pad.material.depthWrite = false

    const cutAndFill = analysis.earthwork_map
    const cutPositions = []
    const fillPositions = []
    cutAndFill.forEach((row, localRow) => row.forEach((cell, localCol) => {
      if (!cell) return
      const position = [
        (bounds.col + localCol - (terrain.width - 1) / 2) * GRID_SPACING,
        platformY + 0.12,
        (bounds.row + localRow - (terrain.height - 1) / 2) * GRID_SPACING,
      ]
      ;(cell > 0 ? cutPositions : fillPositions).push(position)
    }))

    function addEarthworkMarkers(positions, color) {
      if (!positions.length) return
      const geometry = new THREE.BoxGeometry(GRID_SPACING * 0.78, 0.06, GRID_SPACING * 0.78)
      const material = new THREE.MeshStandardMaterial({
        color,
        transparent: true,
        opacity: 0.8,
        roughness: 0.7,
        depthWrite: false,
      })
      const markers = new THREE.InstancedMesh(geometry, material, positions.length)
      const dummy = new THREE.Object3D()
      positions.forEach((position, index) => {
        dummy.position.set(...position)
        dummy.updateMatrix()
        markers.setMatrixAt(index, dummy.matrix)
      })
      prepared.add(markers)
    }

    addEarthworkMarkers(cutPositions, 0xe48c59)
    addEarthworkMarkers(fillPositions, 0x59a9d8)

    const foundation = new THREE.Group()
    world.add(foundation)
    const foundationWidth = platformWidth * 0.78
    const foundationDepth = platformDepth * 0.78
    addBox(
      foundation,
      [foundationWidth, 0.2, foundationDepth],
      [centerX, platformY + 0.15, centerZ],
      0xc3b9a2,
    )
    for (const xSign of [-1, 1]) {
      for (const zSign of [-1, 1]) {
        addBox(
          foundation,
          [0.2, 0.22, 0.2],
          [centerX + xSign * foundationWidth * 0.38, platformY + 0.32, centerZ + zSign * foundationDepth * 0.38],
          0x8e9ba0,
        )
      }
    }

    const structure = new THREE.Group()
    world.add(structure)
    const floors = Math.max(1, Math.min(100, Number(design.floors) || 1))
    const aspectRatio = Number(design.footprint_width) > 0 && Number(design.footprint_length) > 0
      ? Number(design.footprint_width) / Number(design.footprint_length)
      : 0.8
    let buildingWidth = Math.min(foundationWidth * 0.82, foundationDepth * 0.82 / Math.max(aspectRatio, 0.35))
    let buildingDepth = buildingWidth * aspectRatio
    if (design.orientation === 'east' || design.orientation === 'west') {
      ;[buildingWidth, buildingDepth] = [buildingDepth, buildingWidth]
    }
    buildingWidth = Math.max(GRID_SPACING * 2, buildingWidth)
    buildingDepth = Math.max(GRID_SPACING * 2, buildingDepth)
    const floorHeight = 0.52
    const baseY = platformY + 0.28
    const palette = design.building_type === 'Commercial'
      ? { columns: 0x78aabd, beams: 0x8bc4ce, floors: 0x628d9e, walls: 0xc3d2d5, roof: 0x6f959d }
      : design.building_type === 'Industrial'
        ? { columns: 0xa2a9aa, beams: 0xb7bdb9, floors: 0x838d91, walls: 0xc5c5b8, roof: 0x919b9e }
        : { columns: 0x83aebc, beams: 0x91bdc9, floors: 0x789aa6, walls: 0xd5d0bd, roof: 0x8da7a9 }
    const columnMaterial = palette.columns
    const beamMaterial = palette.beams
    const floorMaterial = palette.floors
    const parts = []

    function addPart(size, position, color, delay) {
      const part = addBox(structure, size, position, color, 0)
      part.material.transparent = true
      part.material.depthWrite = false
      parts.push({ mesh: part, delay })
    }

    for (let floor = 0; floor < floors; floor++) {
      const y = baseY + floor * floorHeight
      for (const xSign of [-1, 1]) {
        for (const zSign of [-1, 1]) {
          addPart(
            [0.11, floorHeight, 0.11],
            [centerX + xSign * buildingWidth * 0.45, y + floorHeight / 2, centerZ + zSign * buildingDepth * 0.45],
            columnMaterial,
            (floor + 0.1) / floors,
          )
        }
      }
      addPart(
        [buildingWidth, 0.1, buildingDepth],
        [centerX, y + floorHeight, centerZ],
        floorMaterial,
        (floor + 0.35) / floors,
      )
      addPart(
        [buildingWidth, 0.08, 0.09],
        [centerX, y + floorHeight - 0.06, centerZ - buildingDepth * 0.45],
        beamMaterial,
        (floor + 0.55) / floors,
      )
      addPart(
        [0.09, 0.08, buildingDepth],
        [centerX - buildingWidth * 0.45, y + floorHeight - 0.06, centerZ],
        beamMaterial,
        (floor + 0.7) / floors,
      )
    }

    const completed = new THREE.Group()
    world.add(completed)
    const wallHeight = floors * floorHeight
    for (const [xSign, zSign, width, depth] of [
      [0, -1, buildingWidth, 0.08],
      [-1, 0, 0.08, buildingDepth],
      [0, 1, buildingWidth, 0.08],
      [1, 0, 0.08, buildingDepth],
    ]) {
      addBox(
        completed,
        [width, wallHeight, depth],
        [centerX + xSign * buildingWidth * 0.45, baseY + wallHeight / 2, centerZ + zSign * buildingDepth * 0.45],
        palette.walls,
        0,
      )
    }
    completed.children.forEach(mesh => {
      mesh.material.transparent = true
      mesh.material.opacity = 0
      mesh.material.depthWrite = false
    })
    addBox(
      completed,
      [buildingWidth * 1.08, 0.14, buildingDepth * 1.08],
      [centerX, baseY + wallHeight + 0.08, centerZ],
      palette.roof,
      0,
    )
    completed.children.at(-1).material.transparent = true
    completed.children.at(-1).material.opacity = 0
    completed.children.at(-1).material.depthWrite = false

    const terrainSize = Math.max(terrain.width, terrain.height) * GRID_SPACING
    const buildingHeight = floors * floorHeight
    const viewSize = Math.max(terrainSize, buildingHeight + 3)
    camera.position.set(viewSize * 0.85, viewSize * 0.8, viewSize * 1.1)
    camera.near = 0.1
    camera.far = Math.max(2000, viewSize * 10)
    camera.updateProjectionMatrix()
    controls.target.set(0, Math.max(TERRAIN_HEIGHT * 0.2, buildingHeight * 0.45), 0)
    controls.update()
    state = { proposed, prepared, foundation, parts, completed }
    updateSceneTime(time)
  }

  function updateSceneTime(value) {
    if (!state) return
    const prepProgress = smoothstep(value - 1)
    const foundationProgress = smoothstep(value - 2)
    const structureProgress = THREE.MathUtils.clamp(value - 3, 0, 1)
    const finishedProgress = smoothstep((value - 3.78) / 0.22)
    state.proposed.visible = value < 1.02
    state.prepared.visible = value > 0.92
    state.prepared.children.forEach(child => {
      child.material.opacity = child.isInstancedMesh ? prepProgress * 0.82 : prepProgress * 0.62
    })
    state.foundation.visible = value > 1.92
    state.foundation.children.forEach(child => {
      child.material.opacity = foundationProgress
    })
    state.parts.forEach(({ mesh, delay }) => {
      mesh.material.opacity = smoothstep((structureProgress - delay) * 7) * (1 - finishedProgress * 0.35)
    })
    state.completed.visible = value > 3.7
    state.completed.children.forEach(mesh => {
      mesh.material.opacity = finishedProgress * (mesh.geometry.type === 'BoxGeometry' ? 0.87 : 0.92)
    })
  }

  function setData(data) {
    state = null
    buildWorld(data)
  }

  function setStage(value) {
    targetTime = THREE.MathUtils.clamp(Number(value), 0, 4)
  }

  function resize() {
    const width = container.clientWidth
    const height = container.clientHeight
    if (!width || !height) return
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    renderer.setSize(width, height)
  }

  const observer = new ResizeObserver(resize)
  observer.observe(container)
  window.addEventListener('resize', resize)
  setData(initialData)
  resize()

  function animate() {
    frame = requestAnimationFrame(animate)
    time += (targetTime - time) * 0.12
    if (Math.abs(targetTime - time) < 0.001) time = targetTime
    updateSceneTime(time)
    controls.update()
    renderer.render(scene, camera)
  }
  animate()

  return {
    setData,
    setStage,
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', resize)
      controls.dispose()
      disposeGroup(world)
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}

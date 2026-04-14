import { useEffect, useEffectEvent, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

import type { Fixture } from '../types'
import type { LayoutScene } from '../types'
import type { Product } from '../types'
import type { Zone } from '../types'

type Hit = {
  type: 'fixture' | 'product'
  id: number
  point: THREE.Vector3
}

type AttachedProductDragSnapshot = {
  productId: number
  x: number
  y: number
  z: number
  height: number
}

type StoreSceneProps = {
  sceneData: LayoutScene | null
  selectedProductId: number | null
  selectedFixtureId: number | null
  selectedProductIds: number[]
  selectedFixtureIds: number[]
  interactionLocked: boolean
  onSelectProduct: (productId: number | null, additive?: boolean) => void
  onSelectFixture: (fixtureId: number | null, additive?: boolean) => void
  onDropProduct: (productId: number, x: number, z: number) => void
  onPlaceProductOnFixture: (productId: number, fixtureId: number, offsetX: number, offsetZ: number) => void
  onDropFixture: (fixtureId: number, x: number, z: number) => void
  onSnapProduct: (fixtureId: number, offsetX?: number, offsetZ?: number) => void
  onOpenFixtureDetail: (fixtureId: number) => void
}

type FixtureDropTarget = {
  fixtureId: number
  offsetX: number
  offsetZ: number
  score: number
}

type FixtureDetailAnchor = {
  fixtureId: number
  visible: boolean
  x: number
  y: number
}

const PLACEABLE_FIXTURE_KINDS = new Set(['shelf', 'counter'])
const SLOT_SIDE_GAP = 0.2
const CAMERA_MOVE_SPEED = 36
const LOOK_ROTATION_SPEED = THREE.MathUtils.degToRad(55)
const CAMERA_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'])
const MIN_LOOK_POLAR = 0.12
const MAX_LOOK_POLAR = Math.PI - 0.12
const WORLD_UP = new THREE.Vector3(0, 1, 0)

function isPlaceableFixture(fixture: Fixture) {
  return PLACEABLE_FIXTURE_KINDS.has(fixture.kind) && fixture.placement_capacity > 0
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function isAdditiveSelectionEvent(event: PointerEvent) {
  return event.shiftKey || event.ctrlKey || event.metaKey
}

function polygonBounds(zone: Zone) {
  const ring = (zone.floor_area.coordinates as number[][][])[0] ?? []
  const xs = ring.map(([x]) => x)
  const zs = ring.map(([, z]) => z)

  return {
    width: Math.max(...xs) - Math.min(...xs),
    depth: Math.max(...zs) - Math.min(...zs),
    centerX: (Math.max(...xs) + Math.min(...xs)) / 2,
    centerZ: (Math.max(...zs) + Math.min(...zs)) / 2,
  }
}

function fixtureSlotCapacity(fixture: Fixture) {
  return Math.max(Math.floor(fixture.placement_capacity), 1)
}

function sideSlotPosition(length: number, productLength: number, slotIndex: number, slotsPerSide: number) {
  const normalizedSlot = Math.min(Math.max(slotIndex, 0), Math.max(slotsPerSide - 1, 0))
  const usableHalf = Math.max(length / 2 - productLength / 2 - 0.25, 0)
  if (slotsPerSide <= 1) {
    return 0
  }
  return -usableHalf + normalizedSlot * ((usableHalf * 2) / (slotsPerSide - 1))
}

function fixtureSlotOffset(fixture: Fixture, productLength = 1.5, productDepth = 1, slotIndex: number) {
  const capacity = fixtureSlotCapacity(fixture)
  const normalizedSlot = slotIndex % capacity
  const side = normalizedSlot % 2 === 0 ? -1 : 1
  const sideSlotIndex = Math.floor(normalizedSlot / 2)
  const slotsOnSide = side === -1 ? Math.ceil(capacity / 2) : Math.max(Math.floor(capacity / 2), 1)

  if (fixture.width >= fixture.depth) {
    return {
      offsetX: sideSlotPosition(fixture.width, productLength, sideSlotIndex, slotsOnSide),
      offsetZ: side * (fixture.depth / 2 + productDepth / 2 + SLOT_SIDE_GAP),
    }
  }

  return {
    offsetX: side * (fixture.width / 2 + productDepth / 2 + SLOT_SIDE_GAP),
    offsetZ: sideSlotPosition(fixture.depth, productLength, sideSlotIndex, slotsOnSide),
  }
}

function rotatedFixturePosition(fixture: Fixture, offsetX: number, offsetZ: number) {
  const radians = THREE.MathUtils.degToRad(fixture.rotation_y)
  return {
    x: fixture.x + offsetX * Math.cos(radians) + offsetZ * Math.sin(radians),
    z: fixture.z - offsetX * Math.sin(radians) + offsetZ * Math.cos(radians),
  }
}

function getViewDirection(camera: THREE.PerspectiveCamera, controls: OrbitControls) {
  const direction = controls.target.clone().sub(camera.position)
  if (direction.lengthSq() < 0.0001) {
    camera.getWorldDirection(direction)
  }
  return direction.normalize()
}

function getRightDirection(camera: THREE.PerspectiveCamera, viewDirection: THREE.Vector3) {
  const right = new THREE.Vector3().crossVectors(viewDirection, WORLD_UP)
  if (right.lengthSq() < 0.0001) {
    camera.updateMatrixWorld()
    right.setFromMatrixColumn(camera.matrixWorld, 0)
  }
  return right.normalize()
}

function canUseLookDirection(direction: THREE.Vector3) {
  const offsetDirection = direction.clone().multiplyScalar(-1)
  const polar = new THREE.Spherical().setFromVector3(offsetDirection).phi
  return polar >= MIN_LOOK_POLAR && polar <= MAX_LOOK_POLAR
}

function fixtureLocalOffset(fixture: Fixture, x: number, z: number) {
  const radians = THREE.MathUtils.degToRad(fixture.rotation_y)
  const dx = x - fixture.x
  const dz = z - fixture.z
  return {
    offsetX: dx * Math.cos(radians) - dz * Math.sin(radians),
    offsetZ: dx * Math.sin(radians) + dz * Math.cos(radians),
  }
}

function createSlotMarkerMeshes(fixture: Fixture) {
  const group = new THREE.Group()
  if (!isPlaceableFixture(fixture)) {
    return group
  }

  const material = new THREE.MeshStandardMaterial({
    color: '#fde68a',
    emissive: '#f59e0b',
    emissiveIntensity: 0.18,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  })
  const markerWidth = 1.5
  const markerDepth = 1
  for (let slotIndex = 0; slotIndex < fixture.placement_capacity; slotIndex += 1) {
    const { offsetX, offsetZ } = fixtureSlotOffset(fixture, markerWidth, markerDepth, slotIndex)
    const position = rotatedFixturePosition(fixture, offsetX, offsetZ)
    const marker = new THREE.Mesh(new THREE.BoxGeometry(markerWidth, 0.12, markerDepth), material)
    marker.position.set(position.x, fixture.y + fixture.height / 2, position.z)
    marker.rotation.y = THREE.MathUtils.degToRad(fixture.width >= fixture.depth ? fixture.rotation_y : fixture.rotation_y + 90)
    group.add(marker)
  }
  return group
}

function createFixtureMesh(fixture: Fixture, selected: boolean) {
  const geometry = new THREE.BoxGeometry(fixture.width, fixture.height, fixture.depth)
  const material = new THREE.MeshStandardMaterial({
    color: fixture.color,
    transparent: true,
    opacity: fixture.kind === 'wall' ? 0.88 : 0.94,
    emissive: selected ? '#f97316' : '#000000',
    emissiveIntensity: selected ? 0.35 : 0,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(fixture.x, fixture.y + fixture.height / 2, fixture.z)
  mesh.rotation.y = THREE.MathUtils.degToRad(fixture.rotation_y)
  mesh.userData = { type: 'fixture', id: fixture.id }

  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color: selected ? '#fdba74' : '#e2e8f0', transparent: true, opacity: 0.6 }),
  )
  mesh.add(edges)
  return mesh
}

function createProductMesh(product: Product, selected: boolean) {
  const geometry = new THREE.BoxGeometry(product.width, product.height, product.depth)
  const material = new THREE.MeshStandardMaterial({
    color: product.color,
    emissive: selected ? '#22d3ee' : '#000000',
    emissiveIntensity: selected ? 0.4 : 0,
    metalness: 0.1,
    roughness: 0.45,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(product.x, product.y + product.height / 2, product.z)
  mesh.rotation.y = THREE.MathUtils.degToRad(product.rotation_y)
  mesh.userData = { type: 'product', id: product.id }
  mesh.castShadow = true
  return mesh
}

function applyFixtureSelection(mesh: THREE.Mesh, selected: boolean) {
  const material = mesh.material as THREE.MeshStandardMaterial
  material.emissive.set(selected ? '#f97316' : '#000000')
  material.emissiveIntensity = selected ? 0.35 : 0

  const edgeMaterial = mesh.children[0] instanceof THREE.LineSegments
    ? (mesh.children[0].material as THREE.LineBasicMaterial)
    : null
  if (edgeMaterial) {
    edgeMaterial.color.set(selected ? '#fdba74' : '#e2e8f0')
    edgeMaterial.opacity = 0.6
    edgeMaterial.needsUpdate = true
  }
  material.needsUpdate = true
}

function applyProductSelection(mesh: THREE.Mesh, selected: boolean) {
  const material = mesh.material as THREE.MeshStandardMaterial
  material.emissive.set(selected ? '#22d3ee' : '#000000')
  material.emissiveIntensity = selected ? 0.4 : 0
  material.needsUpdate = true
}

export function StoreScene({
  sceneData,
  selectedProductId,
  selectedFixtureId,
  selectedProductIds,
  selectedFixtureIds,
  interactionLocked,
  onSelectProduct,
  onSelectFixture,
  onDropProduct,
  onPlaceProductOnFixture,
  onDropFixture,
  onSnapProduct,
  onOpenFixtureDetail,
}: StoreSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const storeRootRef = useRef<THREE.Group | null>(null)
  const raycasterRef = useRef(new THREE.Raycaster())
  const pointerRef = useRef(new THREE.Vector2())
  const cameraInitializedRef = useRef(false)
  const sceneDataRef = useRef<LayoutScene | null>(sceneData)
  const selectedProductIdRef = useRef<number | null>(selectedProductId)
  const selectedFixtureIdRef = useRef<number | null>(selectedFixtureId)
  const selectedProductIdsRef = useRef(new Set<number>(selectedProductIds))
  const selectedFixtureIdsRef = useRef(new Set<number>(selectedFixtureIds))
  const interactionLockedRef = useRef(interactionLocked)
  const productMapRef = useRef(new Map<number, Product>())
  const fixtureMapRef = useRef(new Map<number, Fixture>())
  const productMeshRef = useRef(new Map<number, THREE.Mesh>())
  const fixtureMeshRef = useRef(new Map<number, THREE.Mesh>())
  const pressedKeysRef = useRef(new Set<string>())
  const selectionOnlyPointerIdRef = useRef<number | null>(null)
  const fixtureDetailAnchorRef = useRef<FixtureDetailAnchor>({ fixtureId: 0, visible: false, x: 0, y: 0 })
  const [fixtureDetailAnchor, setFixtureDetailAnchor] = useState<FixtureDetailAnchor>({ fixtureId: 0, visible: false, x: 0, y: 0 })
  const dragStateRef = useRef({
    itemType: null as 'product' | 'fixture' | null,
    productId: null as number | null,
    fixtureId: null as number | null,
    active: false,
    moved: false,
    startX: 0,
    startZ: 0,
    lastX: 0,
    lastZ: 0,
    startClientX: 0,
    startClientY: 0,
    attachedProducts: [] as AttachedProductDragSnapshot[],
  })

  const emitSelectProduct = useEffectEvent((productId: number | null, additive = false) => {
    onSelectProduct(productId, additive)
  })
  const emitSelectFixture = useEffectEvent((fixtureId: number | null, additive = false) => {
    onSelectFixture(fixtureId, additive)
  })
  const emitDropProduct = useEffectEvent((productId: number, x: number, z: number) => {
    onDropProduct(productId, x, z)
  })
  const emitPlaceProductOnFixture = useEffectEvent((productId: number, fixtureId: number, offsetX: number, offsetZ: number) => {
    onPlaceProductOnFixture(productId, fixtureId, offsetX, offsetZ)
  })
  const emitDropFixture = useEffectEvent((fixtureId: number, x: number, z: number) => {
    onDropFixture(fixtureId, x, z)
  })
  const emitSnapProduct = useEffectEvent((fixtureId: number, offsetX?: number, offsetZ?: number) => {
    onSnapProduct(fixtureId, offsetX, offsetZ)
  })
  useEffect(() => {
    sceneDataRef.current = sceneData
    selectedProductIdRef.current = selectedProductId
    selectedFixtureIdRef.current = selectedFixtureId
    selectedProductIdsRef.current = new Set(selectedProductIds)
    selectedFixtureIdsRef.current = new Set(selectedFixtureIds)
    interactionLockedRef.current = interactionLocked
  }, [interactionLocked, sceneData, selectedFixtureId, selectedFixtureIds, selectedProductId, selectedProductIds])

  useEffect(() => {
    if (!mountRef.current || rendererRef.current) {
      return
    }

    const mount = mountRef.current
    const productMap = productMapRef.current
    const fixtureMap = fixtureMapRef.current
    const productMeshMap = productMeshRef.current
    const fixtureMeshMap = fixtureMeshRef.current
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#08111f')
    scene.fog = new THREE.Fog('#08111f', 320, 620)

    const camera = new THREE.PerspectiveCamera(55, mount.clientWidth / mount.clientHeight, 0.1, 1000)
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(window.devicePixelRatio)
    renderer.setSize(mount.clientWidth, mount.clientHeight)
    renderer.shadowMap.enabled = true

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = false
    controls.minPolarAngle = MIN_LOOK_POLAR
    controls.maxPolarAngle = MAX_LOOK_POLAR
    controls.minDistance = 26
    controls.maxDistance = 360

    const hemiLight = new THREE.HemisphereLight('#e0f2fe', '#0f172a', 1.1)
    scene.add(hemiLight)

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.8)
    keyLight.position.set(36, 54, 20)
    keyLight.castShadow = true
    scene.add(keyLight)

    mount.appendChild(renderer.domElement)

    sceneRef.current = scene
    cameraRef.current = camera
    rendererRef.current = renderer
    controlsRef.current = controls

    const getHit = (clientX: number, clientY: number): Hit | null => {
      const currentRenderer = rendererRef.current
      const currentCamera = cameraRef.current
      if (!currentRenderer || !currentCamera) {
        return null
      }

      const rect = currentRenderer.domElement.getBoundingClientRect()
      pointerRef.current.x = ((clientX - rect.left) / rect.width) * 2 - 1
      pointerRef.current.y = -((clientY - rect.top) / rect.height) * 2 + 1
      raycasterRef.current.setFromCamera(pointerRef.current, currentCamera)

      const targets = [...productMeshRef.current.values(), ...fixtureMeshRef.current.values()]
      const [hit] = raycasterRef.current.intersectObjects(targets, false)
      if (!hit) {
        return null
      }

      const item = hit.object.userData as Omit<Hit, 'point'> | undefined
      return item?.type ? { ...item, point: hit.point.clone() } : null
    }

    const getFloorPoint = (clientX: number, clientY: number) => {
      const currentRenderer = rendererRef.current
      const currentCamera = cameraRef.current
      const currentLayout = sceneDataRef.current?.layout
      if (!currentRenderer || !currentCamera || !currentLayout) {
        return null
      }

      const rect = currentRenderer.domElement.getBoundingClientRect()
      pointerRef.current.x = ((clientX - rect.left) / rect.width) * 2 - 1
      pointerRef.current.y = -((clientY - rect.top) / rect.height) * 2 + 1
      raycasterRef.current.setFromCamera(pointerRef.current, currentCamera)

      const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
      const intersection = new THREE.Vector3()
      if (!raycasterRef.current.ray.intersectPlane(floorPlane, intersection)) {
        return null
      }

      return {
        x: THREE.MathUtils.clamp(intersection.x, 1, currentLayout.width - 1),
        z: THREE.MathUtils.clamp(intersection.z, 1, currentLayout.depth - 1),
      }
    }

    const getFixtureDropTarget = (product: Product, x: number, z: number): FixtureDropTarget | null => {
      let closestTarget: FixtureDropTarget | null = null
      for (const fixture of fixtureMapRef.current.values()) {
        if (!isPlaceableFixture(fixture)) {
          continue
        }
        const { offsetX, offsetZ } = fixtureLocalOffset(fixture, x, z)
        const sideAxisOffset = fixture.width >= fixture.depth ? offsetZ : offsetX
        const longAxisOffset = fixture.width >= fixture.depth ? offsetX : offsetZ
        const longAxisHalf = (fixture.width >= fixture.depth ? fixture.width : fixture.depth) / 2
        const sideAxisHalf = (fixture.width >= fixture.depth ? fixture.depth : fixture.width) / 2
        const expectedSideDistance = sideAxisHalf + product.depth / 2 + SLOT_SIDE_GAP
        const sideDistance = Math.abs(Math.abs(sideAxisOffset) - expectedSideDistance)
        const longAxisOverflow = Math.max(Math.abs(longAxisOffset) - longAxisHalf - 2, 0)
        const score = sideDistance + longAxisOverflow * 3
        if (sideDistance > Math.max(4, product.depth * 2.5) || longAxisOverflow > 0) {
          continue
        }
        if (!closestTarget || score < closestTarget.score) {
          closestTarget = {
            fixtureId: fixture.id,
            offsetX,
            offsetZ,
            score,
          }
        }
      }
      return closestTarget
    }

    const applyKeyboardCameraControls = (delta: number) => {
      if (interactionLockedRef.current || dragStateRef.current.active || pressedKeysRef.current.size === 0) {
        return null
      }

      const currentCamera = cameraRef.current
      const currentControls = controlsRef.current
      if (!currentCamera || !currentControls) {
        return null
      }

      const viewDirection = getViewDirection(currentCamera, currentControls)
      const lookDistance = currentControls.target.distanceTo(currentCamera.position)
      const right = getRightDirection(currentCamera, viewDirection)
      const cameraMove = new THREE.Vector3()
      const pressedKeys = pressedKeysRef.current

      if (pressedKeys.has('KeyW')) {
        cameraMove.add(viewDirection)
      }
      if (pressedKeys.has('KeyS')) {
        cameraMove.sub(viewDirection)
      }
      if (pressedKeys.has('KeyD')) {
        cameraMove.add(right)
      }
      if (pressedKeys.has('KeyA')) {
        cameraMove.sub(right)
      }

      if (cameraMove.lengthSq() > 0) {
        cameraMove.normalize().multiplyScalar(CAMERA_MOVE_SPEED * delta)
        currentCamera.position.add(cameraMove)
        currentControls.target.add(cameraMove)
      }

      const yaw =
        (pressedKeys.has('ArrowLeft') ? 1 : 0) -
        (pressedKeys.has('ArrowRight') ? 1 : 0)
      const pitch =
        (pressedKeys.has('ArrowUp') ? 1 : 0) -
        (pressedKeys.has('ArrowDown') ? 1 : 0)
      const isLookingWithKeyboard = yaw !== 0 || pitch !== 0

      if (!isLookingWithKeyboard) {
        return null
      }

      const nextViewDirection = getViewDirection(currentCamera, currentControls)
      if (yaw !== 0) {
        nextViewDirection.applyAxisAngle(WORLD_UP, yaw * LOOK_ROTATION_SPEED * delta).normalize()
      }
      if (pitch !== 0) {
        const pitchAxis = getRightDirection(currentCamera, nextViewDirection)
        const pitchedDirection = nextViewDirection
          .clone()
          .applyAxisAngle(pitchAxis, pitch * LOOK_ROTATION_SPEED * delta)
          .normalize()
        if (canUseLookDirection(pitchedDirection)) {
          nextViewDirection.copy(pitchedDirection)
        }
      }

      currentControls.target.copy(currentCamera.position).add(nextViewDirection.multiplyScalar(lookDistance))
      return currentCamera.position.clone()
    }

    const updateFixtureDetailAnchor = () => {
      const currentCamera = cameraRef.current
      const currentRenderer = rendererRef.current
      const selectedFixtureId = selectedFixtureIdRef.current
      if (!currentCamera || !currentRenderer || selectedFixtureId === null) {
        const nextAnchor = { fixtureId: 0, visible: false, x: 0, y: 0 }
        if (fixtureDetailAnchorRef.current.visible) {
          fixtureDetailAnchorRef.current = nextAnchor
          setFixtureDetailAnchor(nextAnchor)
        }
        return
      }

      const fixture = fixtureMapRef.current.get(selectedFixtureId)
      if (!fixture) {
        const nextAnchor = { fixtureId: 0, visible: false, x: 0, y: 0 }
        if (fixtureDetailAnchorRef.current.visible) {
          fixtureDetailAnchorRef.current = nextAnchor
          setFixtureDetailAnchor(nextAnchor)
        }
        return
      }

      const rect = currentRenderer.domElement.getBoundingClientRect()
      const projected = new THREE.Vector3(fixture.x, fixture.y + fixture.height + 2, fixture.z).project(currentCamera)
      const visible = projected.z >= -1 && projected.z <= 1
      const nextAnchor = {
        fixtureId: selectedFixtureId,
        visible,
        x: (projected.x * 0.5 + 0.5) * rect.width,
        y: (-projected.y * 0.5 + 0.5) * rect.height,
      }
      const previous = fixtureDetailAnchorRef.current
      if (
        previous.fixtureId !== nextAnchor.fixtureId ||
        previous.visible !== nextAnchor.visible ||
        Math.abs(previous.x - nextAnchor.x) > 1 ||
        Math.abs(previous.y - nextAnchor.y) > 1
      ) {
        fixtureDetailAnchorRef.current = nextAnchor
        setFixtureDetailAnchor(nextAnchor)
      }
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (interactionLockedRef.current) {
        return
      }
      const hit = getHit(event.clientX, event.clientY)
      if (hit && isAdditiveSelectionEvent(event)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        renderer.domElement.setPointerCapture(event.pointerId)
        selectionOnlyPointerIdRef.current = event.pointerId
        if (hit.type === 'product') {
          emitSelectProduct(hit.id, true)
        } else {
          emitSelectFixture(hit.id, true)
        }
        return
      }

      if (hit?.type === 'product') {
        const product = productMapRef.current.get(hit.id)
        if (!product) {
          return
        }
        event.preventDefault()
        event.stopImmediatePropagation()
        renderer.domElement.setPointerCapture(event.pointerId)
        controls.enabled = false
        dragStateRef.current = {
          itemType: 'product',
          productId: hit.id,
          fixtureId: null,
          active: true,
          moved: false,
          startX: product.x,
          startZ: product.z,
          lastX: product.x,
          lastZ: product.z,
          startClientX: event.clientX,
          startClientY: event.clientY,
          attachedProducts: [],
        }
        emitSelectProduct(hit.id)
        emitSelectFixture(null)
        return
      }

      if (hit?.type === 'fixture') {
        const fixture = fixtureMapRef.current.get(hit.id)
        if (!fixture) {
          return
        }
        event.preventDefault()
        event.stopImmediatePropagation()
        renderer.domElement.setPointerCapture(event.pointerId)
        controls.enabled = false
        const attachedProducts = Array.from(productMapRef.current.values())
          .filter((product) => product.fixture_id === hit.id)
          .map((product) => ({
            productId: product.id,
            x: product.x,
            y: product.y,
            z: product.z,
            height: product.height,
          }))
        dragStateRef.current = {
          itemType: 'fixture',
          productId: null,
          fixtureId: hit.id,
          active: true,
          moved: false,
          startX: fixture.x,
          startZ: fixture.z,
          lastX: fixture.x,
          lastZ: fixture.z,
          startClientX: event.clientX,
          startClientY: event.clientY,
          attachedProducts,
        }
        emitSelectFixture(hit.id)
      }
    }

    const handlePointerMove = (event: PointerEvent) => {
      const dragState = dragStateRef.current
      if (!dragState.active || dragState.itemType === null) {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()

      const point = getFloorPoint(event.clientX, event.clientY)
      if (!point) {
        return
      }

      const distance = Math.hypot(event.clientX - dragState.startClientX, event.clientY - dragState.startClientY)
      if (distance > 4) {
        dragState.moved = true
        if (controlsRef.current) {
          controlsRef.current.enabled = false
        }
      }
      dragState.lastX = point.x
      dragState.lastZ = point.z
      if (dragState.itemType === 'product' && dragState.productId !== null) {
        const mesh = productMeshRef.current.get(dragState.productId)
        const product = productMapRef.current.get(dragState.productId)
        if (!mesh || !product) {
          return
        }
        mesh.position.set(point.x, product.height / 2, point.z)
        return
      }

      if (dragState.itemType === 'fixture' && dragState.fixtureId !== null) {
        const mesh = fixtureMeshRef.current.get(dragState.fixtureId)
        const fixture = fixtureMapRef.current.get(dragState.fixtureId)
        if (!mesh || !fixture) {
          return
        }
        mesh.position.set(point.x, fixture.y + fixture.height / 2, point.z)
        const deltaX = point.x - dragState.startX
        const deltaZ = point.z - dragState.startZ
        for (const attachedProduct of dragState.attachedProducts) {
          const productMesh = productMeshRef.current.get(attachedProduct.productId)
          if (!productMesh) {
            continue
          }
          productMesh.position.set(
            attachedProduct.x + deltaX,
            attachedProduct.y + attachedProduct.height / 2,
            attachedProduct.z + deltaZ,
          )
        }
      }
    }

    const handlePointerUp = (event: PointerEvent) => {
      if (selectionOnlyPointerIdRef.current === event.pointerId) {
        event.preventDefault()
        event.stopImmediatePropagation()
        selectionOnlyPointerIdRef.current = null
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId)
        }
        return
      }

      const dragState = dragStateRef.current
      if (controlsRef.current) {
        controlsRef.current.enabled = true
      }
      if (renderer.domElement.hasPointerCapture(event.pointerId)) {
        renderer.domElement.releasePointerCapture(event.pointerId)
      }

      if (dragState.active && dragState.itemType === 'product' && dragState.productId !== null && dragState.moved) {
        event.preventDefault()
        event.stopImmediatePropagation()
        const product = productMapRef.current.get(dragState.productId)
        const fixtureTarget = product ? getFixtureDropTarget(product, dragState.lastX, dragState.lastZ) : null
        if (fixtureTarget) {
          emitPlaceProductOnFixture(
            dragState.productId,
            fixtureTarget.fixtureId,
            fixtureTarget.offsetX,
            fixtureTarget.offsetZ,
          )
        } else {
          emitDropProduct(dragState.productId, dragState.lastX, dragState.lastZ)
        }
        dragStateRef.current = {
          itemType: null,
          productId: null,
          fixtureId: null,
          active: false,
          moved: false,
          startX: 0,
          startZ: 0,
          lastX: 0,
          lastZ: 0,
          startClientX: 0,
          startClientY: 0,
          attachedProducts: [],
        }
        return
      }

      if (dragState.active && dragState.itemType === 'fixture' && dragState.fixtureId !== null && dragState.moved) {
        event.preventDefault()
        event.stopImmediatePropagation()
        emitDropFixture(dragState.fixtureId, dragState.lastX, dragState.lastZ)
        dragStateRef.current = {
          itemType: null,
          productId: null,
          fixtureId: null,
          active: false,
          moved: false,
          startX: 0,
          startZ: 0,
          lastX: 0,
          lastZ: 0,
          startClientX: 0,
          startClientY: 0,
          attachedProducts: [],
        }
        return
      }

      dragStateRef.current = {
        itemType: null,
        productId: null,
        fixtureId: null,
        active: false,
        moved: false,
        startX: 0,
        startZ: 0,
        lastX: 0,
        lastZ: 0,
        startClientX: 0,
        startClientY: 0,
        attachedProducts: [],
      }

      if (interactionLockedRef.current) {
        return
      }

      const hit = getHit(event.clientX, event.clientY)
      if (!hit) {
        emitSelectFixture(null)
        return
      }
      if (hit.type === 'product') {
        emitSelectProduct(hit.id)
        emitSelectFixture(null)
        return
      }

      emitSelectFixture(hit.id)
      if (selectedProductIdRef.current !== null) {
        const fixture = fixtureMapRef.current.get(hit.id)
        if (fixture) {
          const { offsetX, offsetZ } = fixtureLocalOffset(fixture, hit.point.x, hit.point.z)
          emitSnapProduct(hit.id, offsetX, offsetZ)
          return
        }
        emitSnapProduct(hit.id)
      }
    }

    renderer.domElement.addEventListener('pointerdown', handlePointerDown, { capture: true })
    renderer.domElement.addEventListener('pointermove', handlePointerMove, { capture: true })
    renderer.domElement.addEventListener('pointerup', handlePointerUp, { capture: true })

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!CAMERA_KEYS.has(event.code) || isEditableTarget(event.target)) {
        return
      }
      event.preventDefault()
      pressedKeysRef.current.add(event.code)
    }

    const handleKeyUp = (event: KeyboardEvent) => {
      if (!CAMERA_KEYS.has(event.code)) {
        return
      }
      event.preventDefault()
      pressedKeysRef.current.delete(event.code)
    }

    const handleBlur = () => {
      pressedKeysRef.current.clear()
    }

    const handleResize = () => {
      if (!mountRef.current || !rendererRef.current || !cameraRef.current) {
        return
      }
      const width = mountRef.current.clientWidth
      const height = mountRef.current.clientHeight
      rendererRef.current.setSize(width, height)
      cameraRef.current.aspect = width / height
      cameraRef.current.updateProjectionMatrix()
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleBlur)
    window.addEventListener('resize', handleResize)

    const clock = new THREE.Clock()
    const animate = () => {
      const lockedCameraPosition = applyKeyboardCameraControls(Math.min(clock.getDelta(), 0.05))
      controls.update()
      if (lockedCameraPosition) {
        camera.position.copy(lockedCameraPosition)
        camera.lookAt(controls.target)
      }
      updateFixtureDetailAnchor()
      renderer.render(scene, camera)
    }
    renderer.setAnimationLoop(animate)

    return () => {
      window.removeEventListener('resize', handleResize)
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown, { capture: true })
      renderer.domElement.removeEventListener('pointermove', handlePointerMove, { capture: true })
      renderer.domElement.removeEventListener('pointerup', handlePointerUp, { capture: true })
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
      window.removeEventListener('blur', handleBlur)
      renderer.setAnimationLoop(null)
      renderer.dispose()
      mount.removeChild(renderer.domElement)
      rendererRef.current = null
      sceneRef.current = null
      cameraRef.current = null
      controlsRef.current = null
      storeRootRef.current = null
      productMap.clear()
      fixtureMap.clear()
      productMeshMap.clear()
      fixtureMeshMap.clear()
      cameraInitializedRef.current = false
    }
  }, [])

  useEffect(() => {
    const scene = sceneRef.current
    const controls = controlsRef.current
    if (!scene || !controls || !sceneData) {
      return
    }

    productMapRef.current = new Map(sceneData.products.map((item) => [item.id, item]))
    fixtureMapRef.current = new Map(sceneData.fixtures.map((item) => [item.id, item]))
    productMeshRef.current.clear()
    fixtureMeshRef.current.clear()

    if (storeRootRef.current) {
      scene.remove(storeRootRef.current)
    }

    const storeRoot = new THREE.Group()
    const floorMaterial = new THREE.MeshStandardMaterial({
      color: sceneData.layout.floor_color,
      metalness: 0.08,
      roughness: 0.92,
    })
    if (sceneData.layout.floorplan_image_url) {
      new THREE.TextureLoader().load(sceneData.layout.floorplan_image_url, (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = rendererRef.current?.capabilities.getMaxAnisotropy() ?? 1
        floorMaterial.map = texture
        floorMaterial.color.set('#ffffff')
        floorMaterial.needsUpdate = true
      })
    }
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(sceneData.layout.width, sceneData.layout.depth), floorMaterial)
    floor.receiveShadow = true
    floor.rotation.x = -Math.PI / 2
    floor.position.set(sceneData.layout.width / 2, 0, sceneData.layout.depth / 2)
    storeRoot.add(floor)

    if (!sceneData.layout.floorplan_image_url) {
      const grid = new THREE.GridHelper(Math.max(sceneData.layout.width, sceneData.layout.depth), 24, '#1d4ed8', '#16263e')
      grid.position.set(sceneData.layout.width / 2, 0.02, sceneData.layout.depth / 2)
      storeRoot.add(grid)
    }

    const wallMaterial = new THREE.MeshStandardMaterial({
      color: '#111827',
      transparent: true,
      opacity: 0.9,
    })
    const walls = [
      new THREE.Mesh(new THREE.BoxGeometry(sceneData.layout.width, sceneData.layout.wall_height, 1.4), wallMaterial),
      new THREE.Mesh(new THREE.BoxGeometry(sceneData.layout.width, sceneData.layout.wall_height, 1.4), wallMaterial),
      new THREE.Mesh(new THREE.BoxGeometry(1.4, sceneData.layout.wall_height, sceneData.layout.depth), wallMaterial),
      new THREE.Mesh(new THREE.BoxGeometry(1.4, sceneData.layout.wall_height, sceneData.layout.depth), wallMaterial),
    ]
    walls[0].position.set(sceneData.layout.width / 2, sceneData.layout.wall_height / 2, 0)
    walls[1].position.set(sceneData.layout.width / 2, sceneData.layout.wall_height / 2, sceneData.layout.depth)
    walls[2].position.set(0, sceneData.layout.wall_height / 2, sceneData.layout.depth / 2)
    walls[3].position.set(sceneData.layout.width, sceneData.layout.wall_height / 2, sceneData.layout.depth / 2)
    walls.forEach((wall) => storeRoot.add(wall))

    for (const zone of sceneData.zones) {
      const bounds = polygonBounds(zone)
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(bounds.width, zone.max_height - zone.min_height, bounds.depth),
        new THREE.MeshStandardMaterial({
          color: zone.color,
          transparent: true,
          opacity: 0.1,
          depthWrite: false,
        }),
      )
      mesh.position.set(bounds.centerX, zone.min_height + (zone.max_height - zone.min_height) / 2, bounds.centerZ)
      storeRoot.add(mesh)
    }

    for (const fixture of sceneData.fixtures) {
      const mesh = createFixtureMesh(fixture, selectedFixtureIdsRef.current.has(fixture.id))
      fixtureMeshRef.current.set(fixture.id, mesh)
      storeRoot.add(mesh)
      if (selectedFixtureIdsRef.current.has(fixture.id) || selectedProductIdsRef.current.size > 0) {
        storeRoot.add(createSlotMarkerMeshes(fixture))
      }
    }

    for (const product of sceneData.products) {
      const mesh = createProductMesh(product, selectedProductIdsRef.current.has(product.id))
      productMeshRef.current.set(product.id, mesh)
      storeRoot.add(mesh)
    }

    storeRootRef.current = storeRoot
    scene.add(storeRoot)

    if (!cameraInitializedRef.current && cameraRef.current) {
      cameraRef.current.position.set(
        sceneData.layout.width * 0.5,
        Math.max(sceneData.layout.width, sceneData.layout.depth) * 1.2,
        sceneData.layout.depth * 0.68,
      )
      controls.target.set(sceneData.layout.width / 2, 0, sceneData.layout.depth / 2)
      cameraInitializedRef.current = true
    }
  }, [sceneData, selectedFixtureId, selectedFixtureIds, selectedProductId, selectedProductIds])

  useEffect(() => {
    for (const [fixtureId, mesh] of fixtureMeshRef.current) {
      applyFixtureSelection(mesh, selectedFixtureIds.includes(fixtureId))
    }
    for (const [productId, mesh] of productMeshRef.current) {
      applyProductSelection(mesh, selectedProductIds.includes(productId))
    }
  }, [selectedFixtureId, selectedFixtureIds, selectedProductId, selectedProductIds])

  return (
    <div className="relative h-[34rem] w-full overflow-hidden rounded-[1.5rem] border border-white/10 bg-slate-950" ref={mountRef}>
      {fixtureDetailAnchor.visible ? (
        <button
          className="absolute z-10 rounded-full border border-amber-200/40 bg-amber-300/90 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-lg shadow-amber-950/30 transition hover:bg-amber-200"
          style={{
            left: `${fixtureDetailAnchor.x}px`,
            top: `${fixtureDetailAnchor.y}px`,
            transform: 'translate(-50%, -135%)',
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onOpenFixtureDetail(fixtureDetailAnchor.fixtureId)}
        >
          Detail
        </button>
      ) : null}
    </div>
  )
}

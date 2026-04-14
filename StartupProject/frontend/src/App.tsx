import { startTransition, useEffect, useEffectEvent, useMemo, useState } from 'react'

import { createFixture } from './api'
import { createProduct } from './api'
import { deleteFixture } from './api'
import { deleteProduct } from './api'
import { getNearestFixture } from './api'
import { getScene } from './api'
import { getTaskStatus } from './api'
import { getZoneProducts } from './api'
import { kickoffRebalance } from './api'
import { moveFixture } from './api'
import { moveProduct } from './api'
import { updateFixtureCapacities } from './api'
import { updateFixtureCapacity } from './api'
import { updateFixtureSize } from './api'
import { updateFixtureSizes } from './api'
import { updateProductSize } from './api'
import { updateProductSizes } from './api'
import { StoreScene } from './components/StoreScene'
import type { Fixture } from './types'
import type { LayoutScene } from './types'
import type { Product } from './types'
import type { TaskStatus } from './types'

const LAYOUT_CODE = 'gangnam-popup-3d'
const SLOT_SIDE_GAP = 0.2
const MAX_DETAIL_PANELS = 4

const FIXTURE_DIMENSION_DEFAULTS: Record<string, { width: string; depth: string; height: string; placementCapacity: string }> = {
  shelf: { width: '14', depth: '5', height: '7', placementCapacity: '12' },
  counter: { width: '18', depth: '6', height: '5', placementCapacity: '8' },
  aisle: { width: '12', depth: '22', height: '0.3', placementCapacity: '0' },
  wall: { width: '2', depth: '18', height: '12', placementCapacity: '0' },
}

type FixtureDraft = {
  name: string
  kind: string
  color: string
  x: string
  z: string
  width: string
  depth: string
  height: string
  placementCapacity: string
}

type ProductDraft = {
  name: string
  sku: string
  brand: string
  color: string
  x: string
  z: string
  width: string
  depth: string
  height: string
  useSelectedFixture: boolean
}

type SizeDraft = {
  width: string
  depth: string
  height: string
}

type FixtureSide = 'left' | 'right'

type DetailPanel = {
  fixtureId: number
  side: FixtureSide
}

type MoveUndo =
  | {
      type: 'product'
      label: string
      product: Product
    }
  | {
      type: 'fixture'
      label: string
      fixture: Fixture
    }

function getCenterPoint(sceneData: LayoutScene | null) {
  if (!sceneData) {
    return { x: '60', z: '42' }
  }
  return {
    x: String(Math.round(sceneData.layout.width / 2)),
    z: String(Math.round(sceneData.layout.depth / 2)),
  }
}

function parseOptionalNumber(value: string) {
  const trimmed = value.trim()
  if (!trimmed) {
    return undefined
  }
  const numeric = Number(trimmed)
  if (!Number.isFinite(numeric)) {
    throw new Error(`Invalid numeric value: ${value}`)
  }
  return numeric
}

function parsePositiveOptionalNumber(value: string, label: string) {
  const numeric = parseOptionalNumber(value)
  if (numeric !== undefined && numeric <= 0) {
    throw new Error(`${label} must be greater than 0.`)
  }
  return numeric
}

function parsePositiveRequiredNumber(value: string, label: string) {
  const numeric = parsePositiveOptionalNumber(value, label)
  if (numeric === undefined) {
    throw new Error(`${label} must be provided.`)
  }
  return numeric
}

function parseNonNegativeInteger(value: string, label: string) {
  const numeric = parseOptionalNumber(value)
  if (numeric === undefined) {
    return undefined
  }
  if (!Number.isInteger(numeric) || numeric < 0) {
    throw new Error(`${label} must be a non-negative whole number.`)
  }
  return numeric
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function fixtureLocalOffset(fixture: Fixture, x: number, z: number) {
  const radians = (fixture.rotation_y * Math.PI) / 180
  const dx = x - fixture.x
  const dz = z - fixture.z
  return {
    offsetX: dx * Math.cos(radians) - dz * Math.sin(radians),
    offsetZ: dx * Math.sin(radians) + dz * Math.cos(radians),
  }
}

function sideSlotPosition(length: number, productLength: number, slotIndex: number, slotsPerSide: number) {
  const usableHalf = Math.max(length / 2 - productLength / 2 - 0.25, 0)
  if (slotsPerSide <= 1) {
    return 0
  }
  return -usableHalf + slotIndex * ((usableHalf * 2) / (slotsPerSide - 1))
}

function fixtureSideSign(side: FixtureSide) {
  return side === 'left' ? -1 : 1
}

function fixtureSideSlotCount(fixture: Fixture, side: FixtureSide) {
  const capacity = Math.max(Math.floor(fixture.placement_capacity), 0)
  return side === 'left' ? Math.ceil(capacity / 2) : Math.floor(capacity / 2)
}

function fixtureSideOffset(fixture: Fixture, product: Product, side: FixtureSide, sideSlotIndex: number) {
  const slotsOnSide = Math.max(fixtureSideSlotCount(fixture, side), 1)
  const sideSign = fixtureSideSign(side)

  if (fixture.width >= fixture.depth) {
    return {
      offsetX: sideSlotPosition(fixture.width, product.width, sideSlotIndex, slotsOnSide),
      offsetZ: sideSign * (fixture.depth / 2 + product.depth / 2 + SLOT_SIDE_GAP),
    }
  }

  return {
    offsetX: sideSign * (fixture.width / 2 + product.depth / 2 + SLOT_SIDE_GAP),
    offsetZ: sideSlotPosition(fixture.depth, product.width, sideSlotIndex, slotsOnSide),
  }
}

function productFixtureSide(fixture: Fixture, product: Product): FixtureSide {
  const { offsetX, offsetZ } = fixtureLocalOffset(fixture, product.x, product.z)
  const sideAxisOffset = fixture.width >= fixture.depth ? offsetZ : offsetX
  return sideAxisOffset < 0 ? 'left' : 'right'
}

function nearestFixtureSideSlotIndex(fixture: Fixture, product: Product, side: FixtureSide) {
  const slotCount = fixtureSideSlotCount(fixture, side)
  if (slotCount === 0) {
    return -1
  }

  const { offsetX, offsetZ } = fixtureLocalOffset(fixture, product.x, product.z)
  let nearestSlotIndex = 0
  let nearestDistance = Number.POSITIVE_INFINITY
  for (let slotIndex = 0; slotIndex < slotCount; slotIndex += 1) {
    const slotOffset = fixtureSideOffset(fixture, product, side, slotIndex)
    const distance = Math.hypot(slotOffset.offsetX - offsetX, slotOffset.offsetZ - offsetZ)
    if (distance < nearestDistance) {
      nearestDistance = distance
      nearestSlotIndex = slotIndex
    }
  }
  return nearestSlotIndex
}

function fixtureFaceLength(fixture: Fixture) {
  return fixture.width >= fixture.depth ? fixture.width : fixture.depth
}

function fixtureFaceLocalPosition(fixture: Fixture, product: Product) {
  const { offsetX, offsetZ } = fixtureLocalOffset(fixture, product.x, product.z)
  return fixture.width >= fixture.depth ? offsetX : offsetZ
}

function fixtureFaceSlotPercent(fixture: Fixture, product: Product | null, side: FixtureSide, slotIndex: number) {
  const faceLength = fixtureFaceLength(fixture)
  const productLength = product?.width ?? 1.5
  const slotCount = Math.max(fixtureSideSlotCount(fixture, side), 1)
  const slotPosition = sideSlotPosition(faceLength, productLength, slotIndex, slotCount)
  return ((slotPosition + faceLength / 2) / faceLength) * 100
}

function fixtureProductLeftPercent(fixture: Fixture, product: Product) {
  const faceLength = fixtureFaceLength(fixture)
  return ((fixtureFaceLocalPosition(fixture, product) + faceLength / 2) / faceLength) * 100
}

function getSizeDraft(item: Fixture | Product | null): SizeDraft {
  return {
    width: item ? String(item.width) : '',
    depth: item ? String(item.depth) : '',
    height: item ? String(item.height) : '',
  }
}

function getSharedSizeDraft(items: Array<Fixture | Product>): SizeDraft {
  if (items.length === 0) {
    return getSizeDraft(null)
  }
  const [first] = items
  const sameWidth = items.every((item) => item.width === first.width)
  const sameDepth = items.every((item) => item.depth === first.depth)
  const sameHeight = items.every((item) => item.height === first.height)
  return {
    width: sameWidth ? String(first.width) : '',
    depth: sameDepth ? String(first.depth) : '',
    height: sameHeight ? String(first.height) : '',
  }
}

function getSharedFixtureCapacityDraft(fixtures: Fixture[]) {
  if (fixtures.length === 0) {
    return ''
  }
  const [first] = fixtures
  return fixtures.every((item) => item.placement_capacity === first.placement_capacity)
    ? String(first.placement_capacity)
    : ''
}

function App() {
  const [sceneData, setSceneData] = useState<LayoutScene | null>(null)
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null)
  const [selectedFixtureId, setSelectedFixtureId] = useState<number | null>(null)
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([])
  const [selectedFixtureIds, setSelectedFixtureIds] = useState<number[]>([])
  const [responseLog, setResponseLog] = useState('Loading 3D scene...')
  const [busy, setBusy] = useState(false)
  const [taskStatus, setTaskStatus] = useState<TaskStatus | null>(null)
  const [fixtureCapacityDraft, setFixtureCapacityDraft] = useState('')
  const [fixtureSizeDraft, setFixtureSizeDraft] = useState<SizeDraft>(getSizeDraft(null))
  const [productSizeDraft, setProductSizeDraft] = useState<SizeDraft>(getSizeDraft(null))
  const [bulkSizeDraft, setBulkSizeDraft] = useState<SizeDraft>(getSizeDraft(null))
  const [bulkFixtureCapacityDraft, setBulkFixtureCapacityDraft] = useState('')
  const [detailPanels, setDetailPanels] = useState<DetailPanel[]>([])
  const [tempProductIds, setTempProductIds] = useState<number[]>([])
  const [selectedTempProductId, setSelectedTempProductId] = useState<number | null>(null)
  const [lastMoveUndo, setLastMoveUndo] = useState<MoveUndo | null>(null)
  const [fixtureDraft, setFixtureDraft] = useState<FixtureDraft>({
    name: 'New Shelf',
    kind: 'shelf',
    color: '#7DD3FC',
    x: '',
    z: '',
    ...FIXTURE_DIMENSION_DEFAULTS.shelf,
  })
  const [productDraft, setProductDraft] = useState<ProductDraft>({
    name: 'New Product',
    sku: '',
    brand: 'Demo',
    color: '#F8FAFC',
    x: '',
    z: '',
    width: '1.5',
    depth: '1',
    height: '0.7',
    useSelectedFixture: true,
  })

  const selectedProduct = sceneData?.products.find((item) => item.id === selectedProductId) ?? null
  const selectedFixture = sceneData?.fixtures.find((item) => item.id === selectedFixtureId) ?? null
  const selectedProducts = sceneData?.products.filter((item) => selectedProductIds.includes(item.id)) ?? []
  const selectedFixtures = sceneData?.fixtures.filter((item) => selectedFixtureIds.includes(item.id)) ?? []
  const selectedItemCount = selectedProducts.length + selectedFixtures.length
  const tempProducts = sceneData?.products.filter((item) => tempProductIds.includes(item.id)) ?? []
  const selectedTempProduct = tempProducts.find((item) => item.id === selectedTempProductId) ?? null
  const visibleSceneData = useMemo(() => {
    if (!sceneData || tempProductIds.length === 0) {
      return sceneData
    }
    const tempProductIdSet = new Set(tempProductIds)
    return {
      ...sceneData,
      products: sceneData.products.filter((item) => !tempProductIdSet.has(item.id)),
    }
  }, [sceneData, tempProductIds])

  useEffect(() => {
    setFixtureCapacityDraft(selectedFixture ? String(selectedFixture.placement_capacity) : '')
    setFixtureSizeDraft(getSizeDraft(selectedFixture))
  }, [selectedFixture])

  useEffect(() => {
    setProductSizeDraft(getSizeDraft(selectedProduct))
  }, [selectedProduct])

  useEffect(() => {
    const nextSelectedFixtures = sceneData?.fixtures.filter((item) => selectedFixtureIds.includes(item.id)) ?? []
    const nextSelectedProducts = sceneData?.products.filter((item) => selectedProductIds.includes(item.id)) ?? []
    setBulkSizeDraft(getSharedSizeDraft([...nextSelectedFixtures, ...nextSelectedProducts]))
    setBulkFixtureCapacityDraft(getSharedFixtureCapacityDraft(nextSelectedFixtures))
  }, [sceneData, selectedFixtureIds, selectedProductIds])

  useEffect(() => {
    if (!sceneData) {
      return
    }
    setTempProductIds((current) => current.filter((productId) => sceneData.products.some((item) => item.id === productId)))
    setDetailPanels((current) => current.filter((panel) => sceneData.fixtures.some((item) => item.id === panel.fixtureId)))
  }, [sceneData])

  useEffect(() => {
    if (selectedTempProductId !== null && !tempProductIds.includes(selectedTempProductId)) {
      setSelectedTempProductId(null)
    }
  }, [selectedTempProductId, tempProductIds])

  function handleSelectProduct(productId: number | null, additive = false) {
    if (productId === null) {
      setSelectedProductId(null)
      setSelectedProductIds([])
      return
    }

    if (additive) {
      setSelectedProductIds((current) => {
        const next = current.includes(productId)
          ? current.filter((item) => item !== productId)
          : [...current, productId]
        setSelectedProductId(next.at(-1) ?? null)
        return next
      })
      return
    }

    setSelectedProductId(productId)
    setSelectedProductIds([productId])
    setSelectedFixtureId(null)
    setSelectedFixtureIds([])
  }

  function handleSelectFixture(fixtureId: number | null, additive = false) {
    if (fixtureId === null) {
      setSelectedFixtureId(null)
      setSelectedFixtureIds([])
      return
    }

    if (additive) {
      setSelectedFixtureIds((current) => {
        const next = current.includes(fixtureId)
          ? current.filter((item) => item !== fixtureId)
          : [...current, fixtureId]
        setSelectedFixtureId(next.at(-1) ?? null)
        return next
      })
      return
    }

    setSelectedFixtureId(fixtureId)
    setSelectedFixtureIds([fixtureId])
  }

  function clearSelection() {
    setSelectedProductId(null)
    setSelectedProductIds([])
    setSelectedFixtureId(null)
    setSelectedFixtureIds([])
  }

  async function refreshScene() {
    const data = await getScene(LAYOUT_CODE)
    startTransition(() => {
      setSceneData(data)
      if (!data.products.some((item) => item.id === selectedProductId)) {
        setSelectedProductId(null)
      }
      setSelectedProductIds((current) => current.filter((productId) => data.products.some((item) => item.id === productId)))
      if (!data.fixtures.some((item) => item.id === selectedFixtureId)) {
        setSelectedFixtureId(null)
      }
      setSelectedFixtureIds((current) => current.filter((fixtureId) => data.fixtures.some((item) => item.id === fixtureId)))
    })
    return data
  }

  useEffect(() => {
    refreshScene()
      .then((data) => {
        const center = getCenterPoint(data)
        setFixtureDraft((current) => ({
          ...current,
          x: current.x || center.x,
          z: current.z || center.z,
        }))
        setProductDraft((current) => ({
          ...current,
          x: current.x || center.x,
          z: current.z || center.z,
        }))
        setResponseLog(`GET /api/layouts/${LAYOUT_CODE}/scene\n\n${JSON.stringify(data, null, 2)}`)
      })
      .catch((error: Error) => {
        setResponseLog(error.message)
      })
  }, [])

  useEffect(() => {
    if (!taskStatus || taskStatus.status === 'SUCCESS' || taskStatus.status === 'FAILURE') {
      return
    }

    const timer = window.setTimeout(async () => {
      try {
        const nextStatus = await getTaskStatus(taskStatus.task_id)
        setTaskStatus(nextStatus)
        setResponseLog(`GET /api/tasks/${taskStatus.task_id}\n\n${JSON.stringify(nextStatus, null, 2)}`)
        if (nextStatus.status === 'SUCCESS') {
          const data = await refreshScene()
          setResponseLog(
            `GET /api/tasks/${taskStatus.task_id}\n\n${JSON.stringify(nextStatus, null, 2)}\n\nUpdated scene:\n${JSON.stringify(data, null, 2)}`,
          )
        }
      } catch (error) {
        setResponseLog(error instanceof Error ? error.message : String(error))
      }
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [taskStatus])

  function updateProducts(nextProducts: Product[], movedProducts: Product[] = []) {
    const movedProductsMap = new Map(movedProducts.map((item) => [item.id, item]))
    nextProducts.forEach((item) => movedProductsMap.set(item.id, item))
    startTransition(() => {
      setSceneData((current) => {
        if (!current) {
          return current
        }
        return {
          ...current,
          products: current.products.map((item) => movedProductsMap.get(item.id) ?? item),
        }
      })
    })
  }

  function updateProduct(nextProduct: Product, movedProducts: Product[] = []) {
    updateProducts([nextProduct], movedProducts)
  }

  function updateFixtures(nextFixtures: Fixture[], movedProducts: Product[] = []) {
    const nextFixtureMap = new Map(nextFixtures.map((item) => [item.id, item]))
    const movedProductsMap = new Map(movedProducts.map((item) => [item.id, item]))
    startTransition(() => {
      setSceneData((current) => {
        if (!current) {
          return current
        }
        return {
          ...current,
          fixtures: current.fixtures.map((item) => nextFixtureMap.get(item.id) ?? item),
          products: current.products.map((item) => movedProductsMap.get(item.id) ?? item),
        }
      })
    })
  }

  function updateFixture(nextFixture: Fixture, movedProducts: Product[] = []) {
    updateFixtures([nextFixture], movedProducts)
  }

  async function handleFloorDrop(productId: number, x: number, z: number) {
    const previousProduct = sceneData?.products.find((item) => item.id === productId) ?? null
    setBusy(true)
    try {
      const response = await moveProduct(LAYOUT_CODE, productId, { x, z, y: 0, clear_fixture: true })
      updateProduct(response.product)
      if (previousProduct) {
        setLastMoveUndo({
          type: 'product',
          label: `${previousProduct.sku} previous position`,
          product: previousProduct,
        })
      }
      setResponseLog(`PATCH /api/layouts/${LAYOUT_CODE}/products/${productId}/placement\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleFixtureProductDrop(productId: number, fixtureId: number, offsetX: number, offsetZ: number) {
    const previousProduct = sceneData?.products.find((item) => item.id === productId) ?? null
    setBusy(true)
    try {
      const response = await moveProduct(LAYOUT_CODE, productId, {
        target_fixture_id: fixtureId,
        offset_x: offsetX,
        offset_z: offsetZ,
      })
      updateProduct(response.product)
      if (previousProduct) {
        setLastMoveUndo({
          type: 'product',
          label: `${previousProduct.sku} previous position`,
          product: previousProduct,
        })
      }
      setResponseLog(`PATCH /api/layouts/${LAYOUT_CODE}/products/${productId}/placement\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleFixtureDrop(fixtureId: number, x: number, z: number) {
    const previousFixture = sceneData?.fixtures.find((item) => item.id === fixtureId) ?? null
    setBusy(true)
    try {
      const response = await moveFixture(LAYOUT_CODE, fixtureId, { x, z, move_attached_products: true })
      updateFixture(response.fixture, response.moved_products)
      if (previousFixture) {
        setLastMoveUndo({
          type: 'fixture',
          label: `${previousFixture.name} previous position`,
          fixture: previousFixture,
        })
      }
      setResponseLog(`PATCH /api/layouts/${LAYOUT_CODE}/fixtures/${fixtureId}/placement\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleSnapToFixture(fixtureId: number, offsetX?: number, offsetZ?: number) {
    if (selectedProductId === null) {
      return
    }
    const previousProduct = sceneData?.products.find((item) => item.id === selectedProductId) ?? null
    setBusy(true)
    try {
      const response = await moveProduct(LAYOUT_CODE, selectedProductId, {
        target_fixture_id: fixtureId,
        offset_x: offsetX,
        offset_z: offsetZ,
      })
      updateProduct(response.product)
      if (previousProduct) {
        setLastMoveUndo({
          type: 'product',
          label: `${previousProduct.sku} previous position`,
          product: previousProduct,
        })
      }
      setResponseLog(
        `PATCH /api/layouts/${LAYOUT_CODE}/products/${selectedProductId}/placement\n\n${JSON.stringify(response, null, 2)}`,
      )
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  function handleOpenFixtureDetail(fixtureId: number) {
    handleSelectFixture(fixtureId)
    setDetailPanels((current) => {
      if (current.some((panel) => panel.fixtureId === fixtureId)) {
        return current
      }
      if (current.length >= MAX_DETAIL_PANELS) {
        setResponseLog(`Detail panel limit reached. Close one panel before opening another fixture detail. Max: ${MAX_DETAIL_PANELS}`)
        return current
      }
      return [...current, { fixtureId, side: 'left' }]
    })
  }

  function updateDetailPanelSide(fixtureId: number, side: FixtureSide) {
    setDetailPanels((current) => current.map((panel) => (
      panel.fixtureId === fixtureId ? { ...panel, side } : panel
    )))
  }

  function closeDetailPanel(fixtureId: number) {
    setDetailPanels((current) => current.filter((panel) => panel.fixtureId !== fixtureId))
  }

  function storeTempProduct(productId: number) {
    setTempProductIds((current) => current.includes(productId) ? current : [...current, productId])
    setSelectedTempProductId(productId)
  }

  async function handleRemoveProductToTemp(product: Product) {
    setBusy(true)
    try {
      const response = await moveProduct(LAYOUT_CODE, product.id, {
        x: product.x,
        y: 0,
        z: product.z,
        rotation_y: product.rotation_y,
        clear_fixture: true,
      })
      updateProduct(response.product)
      storeTempProduct(response.product.id)
      setResponseLog(`PATCH /api/layouts/${LAYOUT_CODE}/products/${product.id}/placement\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleAddTempProductToFixtureSlot(productId: number, fixtureId: number, side: FixtureSide, slotIndex: number) {
    if (!sceneData) {
      return
    }
    const fixture = sceneData.fixtures.find((item) => item.id === fixtureId)
    const product = sceneData.products.find((item) => item.id === productId)
    if (!fixture || !product) {
      return
    }

    setBusy(true)
    try {
      const { offsetX, offsetZ } = fixtureSideOffset(fixture, product, side, slotIndex)
      const response = await moveProduct(LAYOUT_CODE, product.id, {
        target_fixture_id: fixture.id,
        offset_x: offsetX,
        offset_z: offsetZ,
      })
      updateProduct(response.product)
      setTempProductIds((current) => current.filter((item) => item !== productId))
      if (selectedTempProductId === productId) {
        setSelectedTempProductId(null)
      }
      setResponseLog(`PATCH /api/layouts/${LAYOUT_CODE}/products/${product.id}/placement\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleZoneQuery() {
    try {
      const response = await getZoneProducts(LAYOUT_CODE, 'event-zone')
      setResponseLog(`GET /api/layouts/${LAYOUT_CODE}/zones/event-zone/products\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    }
  }

  async function handleNearestFixture() {
    const targetProductId = selectedProductId ?? sceneData?.products[0]?.id
    if (!targetProductId) {
      return
    }
    try {
      const response = await getNearestFixture(LAYOUT_CODE, targetProductId)
      setResponseLog(
        `GET /api/layouts/${LAYOUT_CODE}/products/${targetProductId}/nearest-fixture\n\n${JSON.stringify(response, null, 2)}`,
      )
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    }
  }

  async function handleRebalance() {
    try {
      const kickoff = await kickoffRebalance(LAYOUT_CODE, 'event-zone')
      setTaskStatus({ task_id: kickoff.task_id, status: 'PENDING', meta: null, result: null })
      setResponseLog(`POST /api/layouts/${LAYOUT_CODE}/zones/event-zone/rebalance\n\n${JSON.stringify(kickoff, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    }
  }

  async function handleCreateFixture() {
    setBusy(true)
    try {
      const response = await createFixture(LAYOUT_CODE, {
        name: fixtureDraft.name,
        kind: fixtureDraft.kind,
        color: fixtureDraft.color,
        x: parseOptionalNumber(fixtureDraft.x),
        z: parseOptionalNumber(fixtureDraft.z),
        width: parsePositiveOptionalNumber(fixtureDraft.width, 'Fixture width'),
        depth: parsePositiveOptionalNumber(fixtureDraft.depth, 'Fixture depth'),
        height: parsePositiveOptionalNumber(fixtureDraft.height, 'Fixture height'),
        placement_capacity: parseNonNegativeInteger(fixtureDraft.placementCapacity, 'Fixture slots'),
      })
      await refreshScene()
      handleSelectFixture(response.fixture.id)
      setResponseLog(`POST /api/layouts/${LAYOUT_CODE}/fixtures\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateProduct() {
    setBusy(true)
    try {
      const payload = {
        name: productDraft.name,
        sku: productDraft.sku || undefined,
        brand: productDraft.brand,
        color: productDraft.color,
        x: parseOptionalNumber(productDraft.x),
        z: parseOptionalNumber(productDraft.z),
        width: parsePositiveOptionalNumber(productDraft.width, 'Product width'),
        depth: parsePositiveOptionalNumber(productDraft.depth, 'Product depth'),
        height: parsePositiveOptionalNumber(productDraft.height, 'Product height'),
        target_fixture_id: productDraft.useSelectedFixture ? selectedFixtureId ?? undefined : undefined,
      }
      const response = await createProduct(LAYOUT_CODE, payload)
      await refreshScene()
      handleSelectProduct(response.product.id)
      setResponseLog(`POST /api/layouts/${LAYOUT_CODE}/products\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteSelectedFixture() {
    if (selectedFixtureId === null) {
      return
    }
    setBusy(true)
    try {
      const response = await deleteFixture(LAYOUT_CODE, selectedFixtureId)
      if (lastMoveUndo?.type === 'fixture' && lastMoveUndo.fixture.id === selectedFixtureId) {
        setLastMoveUndo(null)
      }
      setSelectedFixtureId(null)
      setSelectedFixtureIds([])
      await refreshScene()
      setResponseLog(`DELETE /api/layouts/${LAYOUT_CODE}/fixtures/${selectedFixtureId}\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteSelectedProduct() {
    if (selectedProductId === null) {
      return
    }
    setBusy(true)
    try {
      const response = await deleteProduct(LAYOUT_CODE, selectedProductId)
      if (lastMoveUndo?.type === 'product' && lastMoveUndo.product.id === selectedProductId) {
        setLastMoveUndo(null)
      }
      setSelectedProductId(null)
      setSelectedProductIds([])
      await refreshScene()
      setResponseLog(`DELETE /api/layouts/${LAYOUT_CODE}/products/${selectedProductId}\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleUpdateFixtureCapacity() {
    if (selectedFixtureId === null) {
      return
    }
    setBusy(true)
    try {
      const placementCapacity = parseNonNegativeInteger(fixtureCapacityDraft, 'Fixture slots')
      if (placementCapacity === undefined) {
        throw new Error('Fixture slots must be provided.')
      }
      const response = await updateFixtureCapacity(LAYOUT_CODE, selectedFixtureId, {
        placement_capacity: placementCapacity,
      })
      updateFixture(response.fixture, response.moved_products)
      setResponseLog(`PATCH /api/layouts/${LAYOUT_CODE}/fixtures/${selectedFixtureId}/capacity\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleUpdateSelectedFixtureSize() {
    if (selectedFixtureId === null) {
      return
    }
    setBusy(true)
    try {
      const response = await updateFixtureSize(LAYOUT_CODE, selectedFixtureId, {
        width: parsePositiveRequiredNumber(fixtureSizeDraft.width, 'Fixture width'),
        depth: parsePositiveRequiredNumber(fixtureSizeDraft.depth, 'Fixture depth'),
        height: parsePositiveRequiredNumber(fixtureSizeDraft.height, 'Fixture height'),
      })
      updateFixture(response.fixture, response.moved_products)
      setFixtureSizeDraft(getSizeDraft(response.fixture))
      setResponseLog(`PATCH /api/layouts/${LAYOUT_CODE}/fixtures/${selectedFixtureId}/size\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleUpdateSelectedProductSize() {
    if (selectedProductId === null) {
      return
    }
    setBusy(true)
    try {
      const response = await updateProductSize(LAYOUT_CODE, selectedProductId, {
        width: parsePositiveRequiredNumber(productSizeDraft.width, 'Product width'),
        depth: parsePositiveRequiredNumber(productSizeDraft.depth, 'Product depth'),
        height: parsePositiveRequiredNumber(productSizeDraft.height, 'Product height'),
      })
      updateProduct(response.product, response.moved_products)
      setProductSizeDraft(getSizeDraft(response.product))
      setResponseLog(`PATCH /api/layouts/${LAYOUT_CODE}/products/${selectedProductId}/size\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleUpdateSelectedBulkSize() {
    if (selectedItemCount < 2) {
      return
    }

    setBusy(true)
    try {
      const sizePayload = {
        width: parsePositiveRequiredNumber(bulkSizeDraft.width, 'Bulk width'),
        depth: parsePositiveRequiredNumber(bulkSizeDraft.depth, 'Bulk depth'),
        height: parsePositiveRequiredNumber(bulkSizeDraft.height, 'Bulk height'),
      }
      const responses: unknown[] = []
      if (selectedProductIds.length > 0) {
        const productResponse = await updateProductSizes(LAYOUT_CODE, {
          product_ids: selectedProductIds,
          ...sizePayload,
        })
        updateProducts(productResponse.products, productResponse.moved_products)
        responses.push(productResponse)
      }
      if (selectedFixtureIds.length > 0) {
        const fixtureResponse = await updateFixtureSizes(LAYOUT_CODE, {
          fixture_ids: selectedFixtureIds,
          ...sizePayload,
        })
        updateFixtures(fixtureResponse.fixtures, fixtureResponse.moved_products)
        responses.push(fixtureResponse)
      }
      setResponseLog(`PATCH bulk size update\n\n${JSON.stringify(responses, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleUpdateSelectedFixtureCapacities() {
    if (selectedFixtureIds.length === 0) {
      return
    }
    setBusy(true)
    try {
      const placementCapacity = parseNonNegativeInteger(bulkFixtureCapacityDraft, 'Bulk fixture slots')
      if (placementCapacity === undefined) {
        throw new Error('Bulk fixture slots must be provided.')
      }
      const response = await updateFixtureCapacities(LAYOUT_CODE, {
        fixture_ids: selectedFixtureIds,
        placement_capacity: placementCapacity,
      })
      updateFixtures(response.fixtures, response.moved_products)
      setBulkFixtureCapacityDraft(String(placementCapacity))
      setResponseLog(`PATCH /api/layouts/${LAYOUT_CODE}/fixtures/bulk-capacity\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleUndoMove() {
    if (!lastMoveUndo) {
      return
    }
    setBusy(true)
    try {
      if (lastMoveUndo.type === 'fixture') {
        const previousFixture = lastMoveUndo.fixture
        const response = await moveFixture(LAYOUT_CODE, previousFixture.id, {
          x: previousFixture.x,
          y: previousFixture.y,
          z: previousFixture.z,
          rotation_y: previousFixture.rotation_y,
          move_attached_products: true,
        })
        updateFixture(response.fixture, response.moved_products)
        handleSelectFixture(previousFixture.id)
        setLastMoveUndo(null)
        setResponseLog(`UNDO PATCH /api/layouts/${LAYOUT_CODE}/fixtures/${previousFixture.id}/placement\n\n${JSON.stringify(response, null, 2)}`)
        return
      }

      const previousProduct = lastMoveUndo.product
      let response
      if (previousProduct.fixture_id !== null) {
        const fixture = sceneData?.fixtures.find((item) => item.id === previousProduct.fixture_id) ?? null
        if (fixture) {
          const { offsetX, offsetZ } = fixtureLocalOffset(fixture, previousProduct.x, previousProduct.z)
          response = await moveProduct(LAYOUT_CODE, previousProduct.id, {
            target_fixture_id: previousProduct.fixture_id,
            offset_x: offsetX,
            offset_z: offsetZ,
            rotation_y: previousProduct.rotation_y,
          })
        }
      }

      if (!response) {
        response = await moveProduct(LAYOUT_CODE, previousProduct.id, {
          x: previousProduct.x,
          y: previousProduct.y,
          z: previousProduct.z,
          rotation_y: previousProduct.rotation_y,
          clear_fixture: true,
        })
      }

      updateProduct(response.product)
      handleSelectProduct(previousProduct.id)
      setLastMoveUndo(null)
      setResponseLog(`UNDO PATCH /api/layouts/${LAYOUT_CODE}/products/${previousProduct.id}/placement\n\n${JSON.stringify(response, null, 2)}`)
    } catch (error) {
      setResponseLog(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  const deleteSelectedFromKeyboard = useEffectEvent(() => {
    if (busy || isEditableTarget(document.activeElement)) {
      return
    }
    if (selectedProductId !== null) {
      void handleDeleteSelectedProduct()
      return
    }
    if (selectedFixtureId !== null) {
      void handleDeleteSelectedFixture()
    }
  })

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' || isEditableTarget(event.target)) {
        return
      }
      event.preventDefault()
      deleteSelectedFromKeyboard()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(56,189,248,0.18),_transparent_22%),linear-gradient(160deg,#050b15,#0f172a_58%,#111827)] text-slate-100">
      <div className="mx-auto flex min-h-screen max-w-[1600px] flex-col gap-5 px-4 py-5 lg:px-6">
        <header className="rounded-[2rem] border border-white/10 bg-white/5 px-6 py-6 shadow-2xl shadow-cyan-950/30 backdrop-blur">
          <p className="text-xs uppercase tracking-[0.34em] text-cyan-300">React 19 + Vite + Tailwind + Three.js + Django Ninja</p>
          <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-4xl">
              <h1 className="text-4xl font-semibold tracking-tight text-white lg:text-5xl">Retail Layout 3D Demo</h1>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300 lg:text-base">
                Drag products across the floor, drag fixtures to reposition shelves and counters, or
                select a product and click a fixture to snap it in place. New fixtures and products
                can be added from the side panel, moved items can be undone, and selected items can be removed with the button or Delete key.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-4 py-2 text-cyan-100 transition hover:bg-cyan-400/20" href="http://localhost:8000/api/docs" target="_blank" rel="noreferrer">
                Swagger
              </a>
              <a className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-4 py-2 text-emerald-100 transition hover:bg-emerald-400/20" href="http://localhost:8000/admin/" target="_blank" rel="noreferrer">
                Django Admin
              </a>
            </div>
          </div>
        </header>

        <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_28rem]">
          <section className="overflow-hidden rounded-[2rem] border border-white/10 bg-white/5 p-4 shadow-2xl shadow-cyan-950/20 backdrop-blur">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <button className="rounded-full border border-white/10 bg-slate-900/90 px-4 py-2 text-sm text-slate-100 transition hover:border-cyan-300/40 hover:text-cyan-200" onClick={() => void refreshScene()}>
                Refresh Scene
              </button>
              <button
                className="rounded-full border border-amber-300/30 bg-amber-400/10 px-4 py-2 text-sm text-amber-100 transition hover:bg-amber-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => void handleUndoMove()}
                disabled={busy || lastMoveUndo === null}
                title={lastMoveUndo?.label ?? 'No move to undo'}
              >
                Undo Move
              </button>
              <button className="rounded-full border border-white/10 bg-slate-900/90 px-4 py-2 text-sm text-slate-100 transition hover:border-cyan-300/40 hover:text-cyan-200" onClick={() => void handleZoneQuery()}>
                Event Zone Query
              </button>
              <button className="rounded-full border border-white/10 bg-slate-900/90 px-4 py-2 text-sm text-slate-100 transition hover:border-cyan-300/40 hover:text-cyan-200" onClick={() => void handleNearestFixture()}>
                Nearest Fixture
              </button>
              <button className="rounded-full border border-orange-300/30 bg-orange-400/10 px-4 py-2 text-sm text-orange-100 transition hover:bg-orange-400/20" onClick={() => void handleRebalance()}>
                Async Rebalance
              </button>
              {busy ? <span className="text-xs uppercase tracking-[0.24em] text-cyan-200">saving...</span> : null}
            </div>

            <StoreScene
              sceneData={visibleSceneData}
              selectedProductId={selectedProductId}
              selectedFixtureId={selectedFixtureId}
              selectedProductIds={selectedProductIds}
              selectedFixtureIds={selectedFixtureIds}
              interactionLocked={busy}
              onSelectProduct={handleSelectProduct}
              onSelectFixture={handleSelectFixture}
              onDropProduct={handleFloorDrop}
              onPlaceProductOnFixture={handleFixtureProductDrop}
              onDropFixture={handleFixtureDrop}
              onSnapProduct={handleSnapToFixture}
              onOpenFixtureDetail={handleOpenFixtureDetail}
            />

            <div className="mt-4 grid gap-3 text-sm text-slate-300 md:grid-cols-3">
              <div className="rounded-[1.4rem] border border-white/10 bg-slate-950/50 p-4">
                <p className="text-xs uppercase tracking-[0.24em] text-slate-500">Camera</p>
                <p className="mt-2 leading-6">W/A/S/D moves the camera. Arrow keys move only the view target. Hold a key to keep moving.</p>
              </div>
              <div className="rounded-[1.4rem] border border-white/10 bg-slate-950/50 p-4">
                <p className="text-xs uppercase tracking-[0.24em] text-slate-500">Product Move</p>
                <p className="mt-2 leading-6">Drag a product near a highlighted slot, or select a product and click a fixture position to place it there.</p>
              </div>
              <div className="rounded-[1.4rem] border border-white/10 bg-slate-950/50 p-4">
                <p className="text-xs uppercase tracking-[0.24em] text-slate-500">Fixture Move</p>
                <p className="mt-2 leading-6">Drag a fixture to a new floor position. Attached products move with it and stay aligned.</p>
              </div>
            </div>
          </section>

          <aside className="flex flex-col gap-5">
            <section className="rounded-[2rem] border border-white/10 bg-white/5 p-5 shadow-2xl shadow-cyan-950/20 backdrop-blur">
              <p className="text-xs uppercase tracking-[0.24em] text-slate-500">Layout</p>
              <h2 className="mt-2 text-2xl font-semibold text-white">{sceneData?.layout.name ?? 'Loading...'}</h2>
              <p className="mt-3 text-sm leading-6 text-slate-300">{sceneData?.layout.notes}</p>
              {sceneData ? (
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-2xl bg-slate-950/50 p-3">
                    <dt className="text-slate-500">Size</dt>
                    <dd className="mt-1 text-slate-100">{sceneData.layout.width} x {sceneData.layout.depth}</dd>
                  </div>
                  <div className="rounded-2xl bg-slate-950/50 p-3">
                    <dt className="text-slate-500">Wall Height</dt>
                    <dd className="mt-1 text-slate-100">{sceneData.layout.wall_height}</dd>
                  </div>
                  <div className="rounded-2xl bg-slate-950/50 p-3">
                    <dt className="text-slate-500">Fixtures</dt>
                    <dd className="mt-1 text-slate-100">{sceneData.fixtures.length}</dd>
                  </div>
                  <div className="rounded-2xl bg-slate-950/50 p-3">
                    <dt className="text-slate-500">Products</dt>
                    <dd className="mt-1 text-slate-100">{sceneData.products.length}</dd>
                  </div>
                </dl>
              ) : null}
            </section>

            <section className="rounded-[2rem] border border-white/10 bg-white/5 p-5 shadow-2xl shadow-cyan-950/20 backdrop-blur">
              <p className="text-xs uppercase tracking-[0.24em] text-slate-500">Selection</p>
              <div className="mt-3 space-y-4 text-sm">
                <div className="rounded-2xl border border-cyan-300/20 bg-cyan-400/10 p-4 text-slate-300">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-medium text-cyan-100">Multi Select</p>
                      <p className="mt-1 text-xs leading-5 text-cyan-100/75">
                        Shift, Ctrl, or Cmd click products and fixtures to add or remove them from the current selection.
                      </p>
                    </div>
                    <button
                      className="rounded-full border border-white/10 bg-slate-950/60 px-3 py-1 text-xs text-slate-200 transition hover:border-cyan-300/40 disabled:cursor-not-allowed disabled:opacity-40"
                      onClick={clearSelection}
                      disabled={selectedItemCount === 0 || busy}
                    >
                      Clear
                    </button>
                  </div>
                  <p className="mt-3 text-xs text-cyan-100/80">
                    Selected: {selectedProducts.length} products / {selectedFixtures.length} fixtures
                  </p>
                  {selectedItemCount > 1 ? (
                    <div className="mt-3">
                      <div className="grid grid-cols-3 gap-2">
                        <label className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
                          <span className="text-[0.58rem] uppercase tracking-[0.16em] text-slate-500">Width</span>
                          <input
                            className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                            inputMode="decimal"
                            value={bulkSizeDraft.width}
                            onChange={(event) => setBulkSizeDraft((current) => ({ ...current, width: event.target.value }))}
                            placeholder="same width"
                          />
                        </label>
                        <label className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
                          <span className="text-[0.58rem] uppercase tracking-[0.16em] text-slate-500">Depth</span>
                          <input
                            className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                            inputMode="decimal"
                            value={bulkSizeDraft.depth}
                            onChange={(event) => setBulkSizeDraft((current) => ({ ...current, depth: event.target.value }))}
                            placeholder="same depth"
                          />
                        </label>
                        <label className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
                          <span className="text-[0.58rem] uppercase tracking-[0.16em] text-slate-500">Height</span>
                          <input
                            className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                            inputMode="decimal"
                            value={bulkSizeDraft.height}
                            onChange={(event) => setBulkSizeDraft((current) => ({ ...current, height: event.target.value }))}
                            placeholder="same height"
                          />
                        </label>
                      </div>
                      <button
                        className="mt-2 w-full rounded-xl border border-cyan-300/30 bg-cyan-400/10 px-3 py-2 text-xs font-medium text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                        onClick={() => void handleUpdateSelectedBulkSize()}
                        disabled={busy}
                      >
                        Save Bulk Size
                      </button>
                      {selectedFixtures.length > 0 ? (
                        <div className="mt-3 flex gap-2">
                          <label className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
                            <span className="text-[0.58rem] uppercase tracking-[0.16em] text-slate-500">Fixture Slots</span>
                            <input
                              className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                              inputMode="numeric"
                              value={bulkFixtureCapacityDraft}
                              onChange={(event) => setBulkFixtureCapacityDraft(event.target.value)}
                              placeholder="same slots"
                            />
                          </label>
                          <button
                            className="rounded-xl border border-emerald-300/30 bg-emerald-400/10 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                            onClick={() => void handleUpdateSelectedFixtureCapacities()}
                            disabled={busy}
                          >
                            Save Bulk Slots
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <div className="rounded-2xl bg-slate-950/50 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium text-white">Selected Product</p>
                    <button
                      className="rounded-full border border-rose-300/30 bg-rose-400/10 px-3 py-1 text-xs text-rose-100 transition hover:bg-rose-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                      onClick={() => void handleDeleteSelectedProduct()}
                      disabled={selectedProduct === null || busy}
                    >
                      Delete
                    </button>
                  </div>
                  {selectedProduct ? (
                    <div className="mt-2 space-y-1 text-slate-300">
                      <p>{selectedProduct.sku} / {selectedProduct.name}</p>
                      <p>Position: ({selectedProduct.x.toFixed(1)}, {selectedProduct.y.toFixed(1)}, {selectedProduct.z.toFixed(1)})</p>
                      <p>Size: {selectedProduct.width.toFixed(1)} x {selectedProduct.depth.toFixed(1)} x {selectedProduct.height.toFixed(1)}</p>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <label className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
                          <span className="text-[0.58rem] uppercase tracking-[0.16em] text-slate-500">Width</span>
                          <input
                            className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                            inputMode="decimal"
                            value={productSizeDraft.width}
                            onChange={(event) => setProductSizeDraft((current) => ({ ...current, width: event.target.value }))}
                            placeholder="1.5"
                          />
                        </label>
                        <label className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
                          <span className="text-[0.58rem] uppercase tracking-[0.16em] text-slate-500">Depth</span>
                          <input
                            className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                            inputMode="decimal"
                            value={productSizeDraft.depth}
                            onChange={(event) => setProductSizeDraft((current) => ({ ...current, depth: event.target.value }))}
                            placeholder="1"
                          />
                        </label>
                        <label className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
                          <span className="text-[0.58rem] uppercase tracking-[0.16em] text-slate-500">Height</span>
                          <input
                            className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                            inputMode="decimal"
                            value={productSizeDraft.height}
                            onChange={(event) => setProductSizeDraft((current) => ({ ...current, height: event.target.value }))}
                            placeholder="0.7"
                          />
                        </label>
                      </div>
                      <button
                        className="mt-2 w-full rounded-xl border border-cyan-300/30 bg-cyan-400/10 px-3 py-2 text-xs font-medium text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                        onClick={() => void handleUpdateSelectedProductSize()}
                        disabled={busy}
                      >
                        Save Product Size
                      </button>
                      <p>Fixture: {selectedProduct.fixture_id ?? 'Floor placement'}</p>
                      <p>AI Status: {selectedProduct.ai_sync_status}</p>
                    </div>
                  ) : (
                    <p className="mt-2 text-slate-400">Click a product in the 3D scene.</p>
                  )}
                </div>

                <div className="rounded-2xl bg-slate-950/50 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium text-white">Selected Fixture</p>
                    <button
                      className="rounded-full border border-rose-300/30 bg-rose-400/10 px-3 py-1 text-xs text-rose-100 transition hover:bg-rose-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                      onClick={() => void handleDeleteSelectedFixture()}
                      disabled={selectedFixture === null || busy}
                    >
                      Delete
                    </button>
                  </div>
                  {selectedFixture ? (
                    <div className="mt-2 space-y-1 text-slate-300">
                      <p>{selectedFixture.name}</p>
                      <p>{selectedFixture.kind} / {selectedFixture.status}</p>
                      <p>Center: ({selectedFixture.x.toFixed(1)}, {selectedFixture.y.toFixed(1)}, {selectedFixture.z.toFixed(1)})</p>
                      <p>Size: {selectedFixture.width.toFixed(1)} x {selectedFixture.depth.toFixed(1)} x {selectedFixture.height.toFixed(1)}</p>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <label className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
                          <span className="text-[0.58rem] uppercase tracking-[0.16em] text-slate-500">Width</span>
                          <input
                            className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                            inputMode="decimal"
                            value={fixtureSizeDraft.width}
                            onChange={(event) => setFixtureSizeDraft((current) => ({ ...current, width: event.target.value }))}
                            placeholder="14"
                          />
                        </label>
                        <label className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
                          <span className="text-[0.58rem] uppercase tracking-[0.16em] text-slate-500">Depth</span>
                          <input
                            className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                            inputMode="decimal"
                            value={fixtureSizeDraft.depth}
                            onChange={(event) => setFixtureSizeDraft((current) => ({ ...current, depth: event.target.value }))}
                            placeholder="5"
                          />
                        </label>
                        <label className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
                          <span className="text-[0.58rem] uppercase tracking-[0.16em] text-slate-500">Height</span>
                          <input
                            className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                            inputMode="decimal"
                            value={fixtureSizeDraft.height}
                            onChange={(event) => setFixtureSizeDraft((current) => ({ ...current, height: event.target.value }))}
                            placeholder="7"
                          />
                        </label>
                      </div>
                      <button
                        className="mt-2 w-full rounded-xl border border-cyan-300/30 bg-cyan-400/10 px-3 py-2 text-xs font-medium text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                        onClick={() => void handleUpdateSelectedFixtureSize()}
                        disabled={busy}
                      >
                        Save Fixture Size
                      </button>
                      <p>Slots: {selectedFixture.placement_capacity}</p>
                      <div className="mt-3 flex gap-2">
                        <input
                          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500"
                          inputMode="numeric"
                          value={fixtureCapacityDraft}
                          onChange={(event) => setFixtureCapacityDraft(event.target.value)}
                          placeholder="slots"
                        />
                        <button
                          className="rounded-xl border border-cyan-300/30 bg-cyan-400/10 px-3 py-2 text-xs font-medium text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                          onClick={() => void handleUpdateFixtureCapacity()}
                          disabled={busy}
                        >
                          Save Slots
                        </button>
                      </div>
                      <p>Drag the fixture in the scene to move it.</p>
                    </div>
                  ) : (
                    <p className="mt-2 text-slate-400">Click a fixture to inspect it, drag it to move, use it as a product target, or press Delete to remove the selected item.</p>
                  )}
                </div>
              </div>
            </section>

            <section className="rounded-[2rem] border border-white/10 bg-white/5 p-5 shadow-2xl shadow-cyan-950/20 backdrop-blur">
              <p className="text-xs uppercase tracking-[0.24em] text-slate-500">Create Fixture</p>
              <div className="mt-3 grid gap-3">
                <input
                  className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-slate-100 outline-none placeholder:text-slate-500"
                  value={fixtureDraft.name}
                  onChange={(event) => setFixtureDraft((current) => ({ ...current, name: event.target.value }))}
                  placeholder="Fixture name"
                />
                <div className="grid grid-cols-2 gap-3">
                  <select
                    className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-slate-100 outline-none"
                    value={fixtureDraft.kind}
                    onChange={(event) => {
                      const nextKind = event.target.value
                      setFixtureDraft((current) => ({
                        ...current,
                        kind: nextKind,
                        ...(FIXTURE_DIMENSION_DEFAULTS[nextKind] ?? FIXTURE_DIMENSION_DEFAULTS.shelf),
                      }))
                    }}
                  >
                    <option value="shelf">Shelf</option>
                    <option value="counter">Counter</option>
                    <option value="aisle">Aisle</option>
                    <option value="wall">Wall</option>
                  </select>
                  <input
                    className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-slate-100 outline-none placeholder:text-slate-500"
                    value={fixtureDraft.color}
                    onChange={(event) => setFixtureDraft((current) => ({ ...current, color: event.target.value }))}
                    placeholder="#7DD3FC"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2">
                    <span className="text-[0.62rem] uppercase tracking-[0.18em] text-slate-500">Position X</span>
                    <input
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                      inputMode="decimal"
                      value={fixtureDraft.x}
                      onChange={(event) => setFixtureDraft((current) => ({ ...current, x: event.target.value }))}
                      placeholder="96"
                    />
                  </label>
                  <label className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2">
                    <span className="text-[0.62rem] uppercase tracking-[0.18em] text-slate-500">Position Z</span>
                    <input
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                      inputMode="decimal"
                      value={fixtureDraft.z}
                      onChange={(event) => setFixtureDraft((current) => ({ ...current, z: event.target.value }))}
                      placeholder="54"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <label className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2">
                    <span className="text-[0.62rem] uppercase tracking-[0.18em] text-slate-500">Width</span>
                    <input
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                      inputMode="decimal"
                      value={fixtureDraft.width}
                      onChange={(event) => setFixtureDraft((current) => ({ ...current, width: event.target.value }))}
                      placeholder="14"
                    />
                  </label>
                  <label className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2">
                    <span className="text-[0.62rem] uppercase tracking-[0.18em] text-slate-500">Depth</span>
                    <input
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                      inputMode="decimal"
                      value={fixtureDraft.depth}
                      onChange={(event) => setFixtureDraft((current) => ({ ...current, depth: event.target.value }))}
                      placeholder="5"
                    />
                  </label>
                  <label className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2">
                    <span className="text-[0.62rem] uppercase tracking-[0.18em] text-slate-500">Height</span>
                    <input
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                      inputMode="decimal"
                      value={fixtureDraft.height}
                      onChange={(event) => setFixtureDraft((current) => ({ ...current, height: event.target.value }))}
                      placeholder="7"
                    />
                  </label>
                </div>
                <label className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2">
                  <span className="text-[0.62rem] uppercase tracking-[0.18em] text-slate-500">Placement Slots</span>
                  <input
                    className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                    inputMode="numeric"
                    value={fixtureDraft.placementCapacity}
                    onChange={(event) => setFixtureDraft((current) => ({ ...current, placementCapacity: event.target.value }))}
                    placeholder="12"
                  />
                </label>
                <button
                  className="rounded-2xl border border-cyan-300/30 bg-cyan-400/10 px-4 py-3 text-sm font-medium text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={() => void handleCreateFixture()}
                  disabled={busy || !fixtureDraft.name.trim()}
                >
                  Add Fixture
                </button>
              </div>
            </section>

            <section className="rounded-[2rem] border border-white/10 bg-white/5 p-5 shadow-2xl shadow-cyan-950/20 backdrop-blur">
              <p className="text-xs uppercase tracking-[0.24em] text-slate-500">Create Product</p>
              <div className="mt-3 grid gap-3">
                <input
                  className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-slate-100 outline-none placeholder:text-slate-500"
                  value={productDraft.name}
                  onChange={(event) => setProductDraft((current) => ({ ...current, name: event.target.value }))}
                  placeholder="Product name"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-slate-100 outline-none placeholder:text-slate-500"
                    value={productDraft.sku}
                    onChange={(event) => setProductDraft((current) => ({ ...current, sku: event.target.value }))}
                    placeholder="SKU optional"
                  />
                  <input
                    className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-slate-100 outline-none placeholder:text-slate-500"
                    value={productDraft.brand}
                    onChange={(event) => setProductDraft((current) => ({ ...current, brand: event.target.value }))}
                    placeholder="Brand"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2 has-disabled:opacity-40">
                    <span className="text-[0.62rem] uppercase tracking-[0.18em] text-slate-500">Position X</span>
                    <input
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                      inputMode="decimal"
                      value={productDraft.x}
                      onChange={(event) => setProductDraft((current) => ({ ...current, x: event.target.value }))}
                      placeholder="96"
                      disabled={productDraft.useSelectedFixture && selectedFixture !== null}
                    />
                  </label>
                  <label className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2 has-disabled:opacity-40">
                    <span className="text-[0.62rem] uppercase tracking-[0.18em] text-slate-500">Position Z</span>
                    <input
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                      inputMode="decimal"
                      value={productDraft.z}
                      onChange={(event) => setProductDraft((current) => ({ ...current, z: event.target.value }))}
                      placeholder="54"
                      disabled={productDraft.useSelectedFixture && selectedFixture !== null}
                    />
                  </label>
                </div>
                <input
                  className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-slate-100 outline-none placeholder:text-slate-500"
                  value={productDraft.color}
                  onChange={(event) => setProductDraft((current) => ({ ...current, color: event.target.value }))}
                  placeholder="#F8FAFC"
                />
                <div className="grid grid-cols-3 gap-3">
                  <label className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2">
                    <span className="text-[0.62rem] uppercase tracking-[0.18em] text-slate-500">Width</span>
                    <input
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                      inputMode="decimal"
                      value={productDraft.width}
                      onChange={(event) => setProductDraft((current) => ({ ...current, width: event.target.value }))}
                      placeholder="1.5"
                    />
                  </label>
                  <label className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2">
                    <span className="text-[0.62rem] uppercase tracking-[0.18em] text-slate-500">Depth</span>
                    <input
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                      inputMode="decimal"
                      value={productDraft.depth}
                      onChange={(event) => setProductDraft((current) => ({ ...current, depth: event.target.value }))}
                      placeholder="1"
                    />
                  </label>
                  <label className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2">
                    <span className="text-[0.62rem] uppercase tracking-[0.18em] text-slate-500">Height</span>
                    <input
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                      inputMode="decimal"
                      value={productDraft.height}
                      onChange={(event) => setProductDraft((current) => ({ ...current, height: event.target.value }))}
                      placeholder="0.7"
                    />
                  </label>
                </div>
                <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-slate-200">
                  <input
                    type="checkbox"
                    checked={productDraft.useSelectedFixture}
                    onChange={(event) => setProductDraft((current) => ({ ...current, useSelectedFixture: event.target.checked }))}
                  />
                  <span>Snap to selected fixture when available</span>
                </label>
                <button
                  className="rounded-2xl border border-cyan-300/30 bg-cyan-400/10 px-4 py-3 text-sm font-medium text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={() => void handleCreateProduct()}
                  disabled={busy || !productDraft.name.trim()}
                >
                  Add Product
                </button>
              </div>
            </section>

            <section className="rounded-[2rem] border border-white/10 bg-white/5 p-5 shadow-2xl shadow-cyan-950/20 backdrop-blur">
              <p className="text-xs uppercase tracking-[0.24em] text-slate-500">Live API Response</p>
              <pre className="mt-3 max-h-[20rem] overflow-auto rounded-[1.4rem] bg-slate-950/80 p-4 text-xs leading-6 text-cyan-100">{responseLog}</pre>
              {taskStatus ? (
                <p className="mt-3 text-xs uppercase tracking-[0.24em] text-orange-200">Task status: {taskStatus.status}</p>
              ) : null}
            </section>
          </aside>
        </div>
      </div>

      {detailPanels.length > 0 ? (
        <div className="pointer-events-none fixed bottom-28 right-4 top-4 z-40 flex w-[min(42rem,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto">
          {detailPanels.map((panel, panelIndex) => {
            const fixture = sceneData?.fixtures.find((item) => item.id === panel.fixtureId) ?? null
            if (!fixture) {
              return null
            }
            const fixtureProducts = sceneData?.products.filter((item) => item.fixture_id === fixture.id) ?? []
            const sideProducts = fixtureProducts.filter((item) => productFixtureSide(fixture, item) === panel.side)
            const sideSlotCount = fixtureSideSlotCount(fixture, panel.side)
            const faceLength = fixtureFaceLength(fixture)
            const faceHeight = Math.max(fixture.height, ...sideProducts.map((item) => item.height), selectedTempProduct?.height ?? 0.7)

            return (
              <section
                className="pointer-events-auto max-h-[calc(100vh-9rem)] overflow-hidden rounded-[1.5rem] border border-white/10 bg-slate-900/95 shadow-2xl shadow-cyan-950/40 backdrop-blur"
                key={fixture.id}
              >
                <div className="flex flex-col gap-3 border-b border-white/10 bg-white/5 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-[0.62rem] uppercase tracking-[0.22em] text-cyan-300">Fixture Detail {panelIndex + 1}/{MAX_DETAIL_PANELS}</p>
                    <h2 className="mt-1 text-lg font-semibold text-white">{fixture.name}</h2>
                    <p className="mt-1 text-xs text-slate-300">
                      actual front view / size {fixture.width.toFixed(1)} x {fixture.depth.toFixed(1)} x {fixture.height.toFixed(1)} / slots {fixture.placement_capacity}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(['left', 'right'] as FixtureSide[]).map((side) => (
                      <button
                        className={`rounded-full border px-3 py-1.5 text-xs transition ${
                          panel.side === side
                            ? 'border-cyan-300/50 bg-cyan-300/20 text-cyan-100'
                            : 'border-white/10 bg-slate-950/60 text-slate-300 hover:border-cyan-300/40'
                        }`}
                        key={side}
                        onClick={() => updateDetailPanelSide(fixture.id, side)}
                      >
                        {side === 'left' ? 'Left' : 'Right'}
                      </button>
                    ))}
                    <button
                      className="rounded-full border border-white/10 bg-slate-950/70 px-3 py-1.5 text-xs text-slate-200 transition hover:border-rose-300/40 hover:text-rose-100"
                      onClick={() => closeDetailPanel(fixture.id)}
                    >
                      Close
                    </button>
                  </div>
                </div>

                <div className="max-h-[calc(100vh-16rem)] overflow-auto p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs uppercase tracking-[0.22em] text-slate-500">
                      {panel.side === 'left' ? 'Left side' : 'Right side'} front camera
                    </p>
                    <p className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
                      {sideProducts.length} products / {sideSlotCount} slots
                    </p>
                  </div>

                  <div className="mt-3 overflow-x-auto rounded-[1.25rem] border border-cyan-300/15 bg-[radial-gradient(circle_at_35%_20%,rgba(125,211,252,0.16),transparent_28%),linear-gradient(135deg,rgba(15,23,42,0.98),rgba(8,13,24,0.96))] p-4">
                    {sideSlotCount > 0 ? (
                      <div
                        className="relative h-[24rem] overflow-hidden rounded-[1.25rem] border border-white/10 bg-[linear-gradient(180deg,rgba(226,232,240,0.08),rgba(15,23,42,0.32)_34%,rgba(2,6,23,0.92))]"
                        style={{ minWidth: `${Math.max(560, sideSlotCount * 104)}px` }}
                      >
                        <div className="absolute left-8 right-8 top-8 h-[18rem] rounded-[1.5rem] border border-slate-200/20 bg-[linear-gradient(180deg,rgba(71,85,105,0.88),rgba(30,41,59,0.98))] shadow-[0_28px_80px_rgba(0,0,0,0.45)]">
                          <div className="absolute inset-x-0 top-0 h-4 rounded-t-[1.5rem] bg-slate-100/16" />
                          <div className="absolute inset-x-5 top-1/3 h-px bg-slate-200/20" />
                          <div className="absolute inset-x-5 top-2/3 h-px bg-slate-200/14" />
                          <div className="absolute inset-x-0 bottom-0 h-5 rounded-b-[1.5rem] bg-slate-950/50" />
                        </div>

                        {Array.from({ length: sideSlotCount }).map((_, slotIndex) => {
                          const slotProduct = sideProducts.find(
                            (product) => nearestFixtureSideSlotIndex(fixture, product, panel.side) === slotIndex,
                          )
                          const slotLeft = slotProduct
                            ? fixtureProductLeftPercent(fixture, slotProduct)
                            : fixtureFaceSlotPercent(fixture, selectedTempProduct, panel.side, slotIndex)
                          const visualProductWidth = slotProduct
                            ? Math.min(Math.max((slotProduct.width / faceLength) * 100, 7), 28)
                            : Math.min(Math.max(((selectedTempProduct?.width ?? 1.5) / faceLength) * 100, 7), 22)
                          const visualProductHeight = slotProduct
                            ? Math.min(Math.max((slotProduct.height / faceHeight) * 82, 9), 56)
                            : Math.min(Math.max(((selectedTempProduct?.height ?? 0.7) / faceHeight) * 82, 9), 34)

                          return (
                            <div
                              className="absolute bottom-[4.75rem] -translate-x-1/2"
                              key={slotIndex}
                              style={{ left: `${slotLeft}%`, width: `${visualProductWidth}%` }}
                            >
                              <p className="mb-1 text-center text-[0.56rem] uppercase tracking-[0.16em] text-slate-500">S{slotIndex + 1}</p>
                              {slotProduct ? (
                                <div>
                                  <div
                                    className="relative rounded-[1rem] border border-cyan-200/30 bg-[linear-gradient(145deg,rgba(103,232,249,0.3),rgba(14,116,144,0.34)_48%,rgba(15,23,42,0.92))] p-2 shadow-[0_16px_30px_rgba(8,145,178,0.18)]"
                                    style={{ height: `${visualProductHeight * 2.25}px` }}
                                  >
                                    <div className="absolute -bottom-2 left-2 right-1 h-3 skew-x-[-24deg] rounded-b-xl bg-cyan-950/80" />
                                    <p className="relative truncate text-xs font-medium text-cyan-50">{slotProduct.name}</p>
                                    <p className="relative mt-1 truncate text-[0.62rem] text-cyan-100/80">{slotProduct.sku}</p>
                                    <p className="relative mt-1 text-[0.58rem] text-slate-300">
                                      {slotProduct.width.toFixed(1)} x {slotProduct.height.toFixed(1)}
                                    </p>
                                  </div>
                                  <button
                                    className="mt-4 w-full rounded-xl border border-amber-300/30 bg-amber-400/10 px-2 py-1.5 text-[0.68rem] font-medium text-amber-100 transition hover:bg-amber-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                                    disabled={busy}
                                    onClick={() => void handleRemoveProductToTemp(slotProduct)}
                                  >
                                    Remove to Temp
                                  </button>
                                </div>
                              ) : (
                                <div
                                  className="rounded-[1rem] border border-dashed border-white/15 bg-slate-950/55 p-2 text-center shadow-inner shadow-slate-950/60"
                                  style={{ minHeight: `${Math.max(78, visualProductHeight * 2.25)}px` }}
                                >
                                  <p className="text-[0.68rem] text-slate-500">Empty</p>
                                  {selectedTempProduct ? (
                                    <div className="mt-2">
                                      <p className="truncate text-[0.62rem] text-slate-300">
                                        <span className="text-cyan-100">{selectedTempProduct.name}</span>
                                      </p>
                                      <button
                                        className="mt-2 w-full rounded-xl border border-emerald-300/30 bg-emerald-400/10 px-2 py-1.5 text-[0.68rem] font-medium text-emerald-100 transition hover:bg-emerald-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                                        disabled={busy}
                                        onClick={() => void handleAddTempProductToFixtureSlot(selectedTempProduct.id, fixture.id, panel.side, slotIndex)}
                                      >
                                        Place Here
                                      </button>
                                    </div>
                                  ) : (
                                    <p className="mt-3 text-[0.62rem] leading-4 text-slate-500">Select temp product</p>
                                  )}
                                </div>
                              )}
                            </div>
                          )
                        })}

                        <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-slate-950/70 px-3 py-1.5 text-[0.68rem] text-slate-400">
                          <span className="h-2 w-2 rounded-full bg-cyan-300" />
                          Actual front view: product x/height are scaled from stored dimensions.
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-dashed border-white/10 bg-slate-950/60 p-8 text-center text-sm text-slate-400">
                        This side has no slots. Increase fixture slots first.
                      </div>
                    )}
                  </div>

                  <div className="mt-3 rounded-[1.25rem] border border-white/10 bg-slate-950/60 p-3">
                    <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Temporary storage</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">Select one product, then press Place Here in this panel.</p>
                    <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                      {tempProducts.length > 0 ? tempProducts.map((product) => (
                        <button
                          className={`min-w-40 rounded-2xl border px-3 py-2 text-left transition ${
                            selectedTempProductId === product.id
                              ? 'border-cyan-300/50 bg-cyan-300/10 text-cyan-100'
                              : 'border-white/10 bg-slate-900/80 text-slate-300 hover:border-cyan-300/30'
                          }`}
                          key={product.id}
                          onClick={() => setSelectedTempProductId(product.id)}
                        >
                          <span className="block truncate text-xs font-medium">{product.name}</span>
                          <span className="mt-1 block truncate text-[0.62rem] text-slate-500">{product.sku}</span>
                        </button>
                      )) : (
                        <div className="rounded-2xl border border-dashed border-white/10 bg-slate-900/50 px-4 py-3 text-xs text-slate-500">
                          No products in temporary storage.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            )
          })}
        </div>
      ) : null}

      {detailPanels.length > 0 || tempProducts.length > 0 ? (
        <nav className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-5xl rounded-[1.5rem] border border-cyan-300/20 bg-slate-950/90 p-3 shadow-2xl shadow-cyan-950/40 backdrop-blur">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="min-w-44">
              <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">Temp Storage</p>
              <p className="mt-1 text-sm text-slate-300">{tempProducts.length} products ready to edit</p>
            </div>
            <div className="flex flex-1 gap-2 overflow-x-auto pb-1">
              {tempProducts.length > 0 ? tempProducts.map((product) => (
                <div className="flex min-w-56 items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-2" key={product.id}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">{product.name}</p>
                    <p className="truncate text-xs text-slate-400">{product.sku}</p>
                  </div>
                  <div className="flex gap-2">
                    {detailPanels.length > 0 ? (
                      <button
                        className="rounded-lg border border-cyan-300/30 bg-cyan-400/10 px-2 py-1 text-xs text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                        disabled={busy}
                        onClick={() => setSelectedTempProductId(product.id)}
                      >
                        {selectedTempProductId === product.id ? 'Selected' : 'Select'}
                      </button>
                    ) : null}
                    <button
                      className="rounded-lg border border-white/10 bg-slate-900/80 px-2 py-1 text-xs text-slate-300 transition hover:border-rose-300/40 hover:text-rose-100"
                      onClick={() => {
                        setTempProductIds((current) => current.filter((item) => item !== product.id))
                        if (selectedTempProductId === product.id) {
                          setSelectedTempProductId(null)
                        }
                      }}
                    >
                      Hide
                    </button>
                  </div>
                </div>
              )) : (
                <div className="rounded-2xl border border-dashed border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-500">
                  Remove a product from fixture detail to place it here.
                </div>
              )}
            </div>
          </div>
        </nav>
      ) : null}
    </div>
  )
}

export default App

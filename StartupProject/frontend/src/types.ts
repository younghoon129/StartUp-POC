export type GeoShape = {
  type: string
  coordinates: unknown
}

export type LayoutSummary = {
  id: number
  code: string
  name: string
  width: number
  depth: number
  wall_height: number
  floor_color: string
  floorplan_image_url: string
  notes: string
}

export type Transform = {
  x: number
  y: number
  z: number
  width: number
  depth: number
  height: number
  rotation_y: number
}

export type Fixture = Transform & {
  id: number
  code: string
  name: string
  kind: string
  status: string
  color: string
  placement_capacity: number
  floor_footprint: GeoShape
}

export type Zone = {
  id: number
  code: string
  name: string
  purpose: string
  color: string
  min_height: number
  max_height: number
  floor_area: GeoShape
}

export type Product = Transform & {
  id: number
  sku: string
  name: string
  brand: string
  color: string
  ai_sync_status: string
  fixture_id: number | null
  floor_position: GeoShape
}

export type LayoutScene = {
  layout: LayoutSummary
  fixtures: Fixture[]
  zones: Zone[]
  products: Product[]
}

export type ProductMoveRequest = {
  x?: number
  y?: number
  z?: number
  rotation_y?: number
  target_fixture_id?: number
  offset_x?: number
  offset_z?: number
  clear_fixture?: boolean
}

export type ProductMoveResponse = {
  detail: string
  product: Product
}

export type SizeUpdateRequest = {
  width: number
  depth: number
  height: number
}

export type FixtureBulkSizeUpdateRequest = SizeUpdateRequest & {
  fixture_ids: number[]
}

export type FixtureBulkSizeUpdateResponse = {
  detail: string
  fixtures: Fixture[]
  moved_products: Product[]
}

export type FixtureBulkCapacityUpdateRequest = {
  fixture_ids: number[]
  placement_capacity: number
}

export type FixtureBulkCapacityUpdateResponse = {
  detail: string
  fixtures: Fixture[]
  moved_products: Product[]
}

export type ProductBulkSizeUpdateRequest = SizeUpdateRequest & {
  product_ids: number[]
}

export type ProductBulkSizeUpdateResponse = {
  detail: string
  products: Product[]
  moved_products: Product[]
}

export type ProductSizeUpdateResponse = {
  detail: string
  product: Product
  moved_products: Product[]
}

export type FixtureMoveRequest = {
  x: number
  z: number
  y?: number
  rotation_y?: number
  move_attached_products?: boolean
}

export type FixtureMoveResponse = {
  detail: string
  fixture: Fixture
  moved_products: Product[]
}

export type FixtureCreateRequest = {
  name: string
  kind: string
  color: string
  x?: number
  y?: number
  z?: number
  width?: number
  depth?: number
  height?: number
  placement_capacity?: number
  rotation_y?: number
}

export type FixtureCapacityUpdateRequest = {
  placement_capacity: number
}

export type FixtureCreateResponse = {
  detail: string
  fixture: Fixture
}

export type ProductCreateRequest = {
  name: string
  sku?: string
  brand: string
  color: string
  x?: number
  y?: number
  z?: number
  width?: number
  depth?: number
  height?: number
  rotation_y?: number
  target_fixture_id?: number
}

export type ProductCreateResponse = {
  detail: string
  product: Product
}

export type DeleteResponse = {
  detail: string
  deleted_id: number
}

export type TaskKickoff = {
  task_id: string
  detail: string
}

export type TaskStatus = {
  task_id: string
  status: string
  meta: Record<string, unknown> | null
  result: Record<string, unknown> | null
}

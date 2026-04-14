import type { DeleteResponse } from './types'
import type { FixtureBulkCapacityUpdateRequest } from './types'
import type { FixtureBulkCapacityUpdateResponse } from './types'
import type { FixtureBulkSizeUpdateRequest } from './types'
import type { FixtureBulkSizeUpdateResponse } from './types'
import type { FixtureCapacityUpdateRequest } from './types'
import type { FixtureCreateRequest } from './types'
import type { FixtureCreateResponse } from './types'
import type { FixtureMoveRequest } from './types'
import type { FixtureMoveResponse } from './types'
import type { LayoutScene } from './types'
import type { ProductBulkSizeUpdateRequest } from './types'
import type { ProductBulkSizeUpdateResponse } from './types'
import type { ProductCreateRequest } from './types'
import type { ProductCreateResponse } from './types'
import type { ProductMoveRequest } from './types'
import type { ProductMoveResponse } from './types'
import type { ProductSizeUpdateResponse } from './types'
import type { SizeUpdateRequest } from './types'
import type { TaskKickoff } from './types'
import type { TaskStatus } from './types'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  })

  const data = await response.json()
  if (!response.ok) {
    throw new Error(JSON.stringify(data, null, 2))
  }
  return data as T
}

export function getScene(layoutCode: string) {
  return request<LayoutScene>(`/api/layouts/${layoutCode}/scene`)
}

export function getZoneProducts(layoutCode: string, zoneCode: string) {
  return request(`/api/layouts/${layoutCode}/zones/${zoneCode}/products`)
}

export function getNearestFixture(layoutCode: string, productId: number) {
  return request(`/api/layouts/${layoutCode}/products/${productId}/nearest-fixture`)
}

export function createFixture(layoutCode: string, payload: FixtureCreateRequest) {
  return request<FixtureCreateResponse>(`/api/layouts/${layoutCode}/fixtures`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function moveFixture(layoutCode: string, fixtureId: number, payload: FixtureMoveRequest) {
  return request<FixtureMoveResponse>(`/api/layouts/${layoutCode}/fixtures/${fixtureId}/placement`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function updateFixtureCapacity(layoutCode: string, fixtureId: number, payload: FixtureCapacityUpdateRequest) {
  return request<FixtureMoveResponse>(`/api/layouts/${layoutCode}/fixtures/${fixtureId}/capacity`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function updateFixtureSize(layoutCode: string, fixtureId: number, payload: SizeUpdateRequest) {
  return request<FixtureMoveResponse>(`/api/layouts/${layoutCode}/fixtures/${fixtureId}/size`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function updateFixtureSizes(layoutCode: string, payload: FixtureBulkSizeUpdateRequest) {
  return request<FixtureBulkSizeUpdateResponse>(`/api/layouts/${layoutCode}/fixtures/bulk-size`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function updateFixtureCapacities(layoutCode: string, payload: FixtureBulkCapacityUpdateRequest) {
  return request<FixtureBulkCapacityUpdateResponse>(`/api/layouts/${layoutCode}/fixtures/bulk-capacity`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deleteFixture(layoutCode: string, fixtureId: number) {
  return request<DeleteResponse>(`/api/layouts/${layoutCode}/fixtures/${fixtureId}`, {
    method: 'DELETE',
  })
}

export function createProduct(layoutCode: string, payload: ProductCreateRequest) {
  return request<ProductCreateResponse>(`/api/layouts/${layoutCode}/products`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function moveProduct(layoutCode: string, productId: number, payload: ProductMoveRequest) {
  return request<ProductMoveResponse>(`/api/layouts/${layoutCode}/products/${productId}/placement`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function updateProductSize(layoutCode: string, productId: number, payload: SizeUpdateRequest) {
  return request<ProductSizeUpdateResponse>(`/api/layouts/${layoutCode}/products/${productId}/size`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function updateProductSizes(layoutCode: string, payload: ProductBulkSizeUpdateRequest) {
  return request<ProductBulkSizeUpdateResponse>(`/api/layouts/${layoutCode}/products/bulk-size`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deleteProduct(layoutCode: string, productId: number) {
  return request<DeleteResponse>(`/api/layouts/${layoutCode}/products/${productId}`, {
    method: 'DELETE',
  })
}

export function kickoffRebalance(layoutCode: string, zoneCode: string) {
  return request<TaskKickoff>(`/api/layouts/${layoutCode}/zones/${zoneCode}/rebalance`, {
    method: 'POST',
    body: JSON.stringify({ simulate_seconds: 0.25 }),
  })
}

export function getTaskStatus(taskId: string) {
  return request<TaskStatus>(`/api/tasks/${taskId}`)
}

from typing import Any

from ninja import Schema


class LayoutSummarySchema(Schema):
    id: int
    code: str
    name: str
    width: int
    depth: int
    wall_height: int
    floor_color: str
    floorplan_image_url: str
    notes: str


class TransformSchema(Schema):
    x: float
    y: float
    z: float
    width: float
    depth: float
    height: float
    rotation_y: float


class FixtureSchema(TransformSchema):
    id: int
    code: str
    name: str
    kind: str
    status: str
    color: str
    placement_capacity: int
    floor_footprint: dict[str, Any]


class ZoneSchema(Schema):
    id: int
    code: str
    name: str
    purpose: str
    color: str
    min_height: float
    max_height: float
    floor_area: dict[str, Any]


class ProductSchema(TransformSchema):
    id: int
    sku: str
    name: str
    brand: str
    color: str
    ai_sync_status: str
    fixture_id: int | None = None
    floor_position: dict[str, Any]


class LayoutSceneSchema(Schema):
    layout: LayoutSummarySchema
    fixtures: list[FixtureSchema]
    zones: list[ZoneSchema]
    products: list[ProductSchema]


class ZoneProductsSchema(Schema):
    zone: ZoneSchema
    products: list[ProductSchema]


class NearestFixtureSchema(Schema):
    product: ProductSchema
    fixture: FixtureSchema
    distance: float


class RebalanceRequestSchema(Schema):
    simulate_seconds: float = 0.4


class ProductMoveRequestSchema(Schema):
    x: float | None = None
    y: float | None = None
    z: float | None = None
    rotation_y: float | None = None
    target_fixture_id: int | None = None
    offset_x: float | None = None
    offset_z: float | None = None
    clear_fixture: bool = False


class ProductMoveResponseSchema(Schema):
    detail: str
    product: ProductSchema


class SizeUpdateRequestSchema(Schema):
    width: float
    depth: float
    height: float


class FixtureBulkSizeUpdateRequestSchema(SizeUpdateRequestSchema):
    fixture_ids: list[int]


class FixtureBulkSizeUpdateResponseSchema(Schema):
    detail: str
    fixtures: list[FixtureSchema]
    moved_products: list[ProductSchema]


class FixtureBulkCapacityUpdateRequestSchema(Schema):
    fixture_ids: list[int]
    placement_capacity: int


class FixtureBulkCapacityUpdateResponseSchema(Schema):
    detail: str
    fixtures: list[FixtureSchema]
    moved_products: list[ProductSchema]


class ProductBulkSizeUpdateRequestSchema(SizeUpdateRequestSchema):
    product_ids: list[int]


class ProductBulkSizeUpdateResponseSchema(Schema):
    detail: str
    products: list[ProductSchema]
    moved_products: list[ProductSchema]


class ProductSizeUpdateResponseSchema(Schema):
    detail: str
    product: ProductSchema
    moved_products: list[ProductSchema]


class FixtureMoveRequestSchema(Schema):
    x: float
    z: float
    y: float | None = None
    rotation_y: float | None = None
    move_attached_products: bool = True


class FixtureMoveResponseSchema(Schema):
    detail: str
    fixture: FixtureSchema
    moved_products: list[ProductSchema]


class FixtureCreateRequestSchema(Schema):
    name: str
    kind: str = "shelf"
    color: str = "#7DD3FC"
    x: float | None = None
    y: float = 0.0
    z: float | None = None
    width: float | None = None
    depth: float | None = None
    height: float | None = None
    placement_capacity: int | None = None
    rotation_y: float = 0.0


class FixtureCreateResponseSchema(Schema):
    detail: str
    fixture: FixtureSchema


class FixtureCapacityUpdateRequestSchema(Schema):
    placement_capacity: int


class ProductCreateRequestSchema(Schema):
    name: str
    sku: str | None = None
    brand: str = "Demo"
    color: str = "#F8FAFC"
    x: float | None = None
    y: float = 0.0
    z: float | None = None
    width: float = 1.5
    depth: float = 1.0
    height: float = 0.7
    rotation_y: float = 0.0
    target_fixture_id: int | None = None


class ProductCreateResponseSchema(Schema):
    detail: str
    product: ProductSchema


class DeleteResponseSchema(Schema):
    detail: str
    deleted_id: int


class TaskKickoffSchema(Schema):
    task_id: str
    detail: str


class TaskStatusSchema(Schema):
    task_id: str
    status: str
    meta: dict[str, Any] | None = None
    result: dict[str, Any] | None = None

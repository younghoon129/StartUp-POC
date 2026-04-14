from celery.result import AsyncResult
from ninja import Router
from ninja.errors import HttpError

from store_layouts import services
from store_layouts.models import Layout
from store_layouts.schemas import DeleteResponseSchema
from store_layouts.schemas import FixtureBulkCapacityUpdateRequestSchema
from store_layouts.schemas import FixtureBulkCapacityUpdateResponseSchema
from store_layouts.schemas import FixtureBulkSizeUpdateRequestSchema
from store_layouts.schemas import FixtureBulkSizeUpdateResponseSchema
from store_layouts.schemas import FixtureCapacityUpdateRequestSchema
from store_layouts.schemas import FixtureCreateRequestSchema
from store_layouts.schemas import FixtureCreateResponseSchema
from store_layouts.schemas import FixtureMoveRequestSchema
from store_layouts.schemas import FixtureMoveResponseSchema
from store_layouts.schemas import LayoutSceneSchema
from store_layouts.schemas import LayoutSummarySchema
from store_layouts.schemas import NearestFixtureSchema
from store_layouts.schemas import ProductBulkSizeUpdateRequestSchema
from store_layouts.schemas import ProductBulkSizeUpdateResponseSchema
from store_layouts.schemas import ProductCreateRequestSchema
from store_layouts.schemas import ProductCreateResponseSchema
from store_layouts.schemas import ProductMoveRequestSchema
from store_layouts.schemas import ProductMoveResponseSchema
from store_layouts.schemas import ProductSizeUpdateResponseSchema
from store_layouts.schemas import RebalanceRequestSchema
from store_layouts.schemas import SizeUpdateRequestSchema
from store_layouts.schemas import TaskKickoffSchema
from store_layouts.schemas import TaskStatusSchema
from store_layouts.schemas import ZoneProductsSchema
from store_layouts.tasks import rebalance_zone

router = Router(tags=["layouts"])
tasks_router = Router(tags=["tasks"])


@router.get("", response=list[LayoutSummarySchema])
def list_layouts(request):
    return [services.serialize_layout(item) for item in Layout.objects.order_by("name")]


@router.get("/{layout_code}/scene", response=LayoutSceneSchema)
def layout_scene(request, layout_code: str):
    layout = services.get_layout(layout_code)
    return services.build_layout_scene(layout)


@router.get("/{layout_code}/overview", response=LayoutSceneSchema)
def layout_overview(request, layout_code: str):
    layout = services.get_layout(layout_code)
    return services.build_layout_scene(layout)


@router.get("/{layout_code}/zones/{zone_code}/products", response=ZoneProductsSchema)
def zone_products(request, layout_code: str, zone_code: str):
    layout = services.get_layout(layout_code)
    zone = services.get_zone(layout, zone_code)
    return {
        "zone": services.serialize_zone(zone),
        "products": services.products_in_zone(layout, zone),
    }


@router.get("/{layout_code}/products/{product_id}/nearest-fixture", response=NearestFixtureSchema)
def nearest_fixture(request, layout_code: str, product_id: int):
    layout = services.get_layout(layout_code)
    product = services.get_product(layout, product_id)
    return services.nearest_fixture_for_product(layout, product)


@router.post("/{layout_code}/fixtures", response=FixtureCreateResponseSchema)
def create_fixture(request, layout_code: str, payload: FixtureCreateRequestSchema):
    layout = services.get_layout(layout_code)
    fixture = services.create_fixture(
        layout,
        name=payload.name,
        kind=payload.kind,
        color=payload.color,
        x=payload.x,
        y=payload.y,
        z=payload.z,
        width=payload.width,
        depth=payload.depth,
        height=payload.height,
        placement_capacity=payload.placement_capacity,
        rotation_y=payload.rotation_y,
    )
    return {
        "detail": f"{fixture.name} was added to the scene.",
        "fixture": services.serialize_fixture(fixture),
    }


@router.patch("/{layout_code}/fixtures/bulk-size", response=FixtureBulkSizeUpdateResponseSchema)
def update_fixture_sizes(request, layout_code: str, payload: FixtureBulkSizeUpdateRequestSchema):
    layout = services.get_layout(layout_code)
    fixtures, moved_products = services.update_fixture_dimensions_bulk(
        layout,
        fixture_ids=payload.fixture_ids,
        width=payload.width,
        depth=payload.depth,
        height=payload.height,
    )
    return {
        "detail": f"{len(fixtures)} fixture sizes were updated.",
        "fixtures": [services.serialize_fixture(item) for item in fixtures],
        "moved_products": [services.serialize_product(item) for item in moved_products],
    }


@router.patch("/{layout_code}/fixtures/bulk-capacity", response=FixtureBulkCapacityUpdateResponseSchema)
def update_fixture_capacities(request, layout_code: str, payload: FixtureBulkCapacityUpdateRequestSchema):
    layout = services.get_layout(layout_code)
    fixtures, moved_products = services.update_fixture_capacity_bulk(
        layout,
        fixture_ids=payload.fixture_ids,
        placement_capacity=payload.placement_capacity,
    )
    return {
        "detail": f"{len(fixtures)} fixture slot counts were updated.",
        "fixtures": [services.serialize_fixture(item) for item in fixtures],
        "moved_products": [services.serialize_product(item) for item in moved_products],
    }


@router.patch("/{layout_code}/fixtures/{fixture_id}/placement", response=FixtureMoveResponseSchema)
def move_fixture(request, layout_code: str, fixture_id: int, payload: FixtureMoveRequestSchema):
    layout = services.get_layout(layout_code)
    fixture = services.get_fixture(layout, fixture_id)
    fixture, moved_products = services.move_fixture(
        fixture,
        x=payload.x,
        z=payload.z,
        y=payload.y,
        rotation_y=payload.rotation_y,
        move_attached_products=payload.move_attached_products,
    )
    return {
        "detail": f"{fixture.name} was moved.",
        "fixture": services.serialize_fixture(fixture),
        "moved_products": [services.serialize_product(item) for item in moved_products],
    }


@router.patch("/{layout_code}/fixtures/{fixture_id}/capacity", response=FixtureMoveResponseSchema)
def update_fixture_capacity(request, layout_code: str, fixture_id: int, payload: FixtureCapacityUpdateRequestSchema):
    layout = services.get_layout(layout_code)
    fixture = services.get_fixture(layout, fixture_id)
    fixture, moved_products = services.update_fixture_capacity(fixture, payload.placement_capacity)
    return {
        "detail": f"{fixture.name} placement capacity was updated.",
        "fixture": services.serialize_fixture(fixture),
        "moved_products": [services.serialize_product(item) for item in moved_products],
    }


@router.patch("/{layout_code}/fixtures/{fixture_id}/size", response=FixtureMoveResponseSchema)
def update_fixture_size(request, layout_code: str, fixture_id: int, payload: SizeUpdateRequestSchema):
    layout = services.get_layout(layout_code)
    fixture = services.get_fixture(layout, fixture_id)
    fixture, moved_products = services.update_fixture_dimensions(
        fixture,
        width=payload.width,
        depth=payload.depth,
        height=payload.height,
    )
    return {
        "detail": f"{fixture.name} size was updated.",
        "fixture": services.serialize_fixture(fixture),
        "moved_products": [services.serialize_product(item) for item in moved_products],
    }


@router.delete("/{layout_code}/fixtures/{fixture_id}", response=DeleteResponseSchema)
def delete_fixture(request, layout_code: str, fixture_id: int):
    layout = services.get_layout(layout_code)
    fixture = services.get_fixture(layout, fixture_id)
    deleted_id, released_product_ids = services.delete_fixture(fixture)
    detail = f"Fixture {deleted_id} was deleted."
    if released_product_ids:
        detail += f" Released products: {', '.join(str(item) for item in released_product_ids)}."
    return {"detail": detail, "deleted_id": deleted_id}


@router.post("/{layout_code}/products", response=ProductCreateResponseSchema)
def create_product(request, layout_code: str, payload: ProductCreateRequestSchema):
    layout = services.get_layout(layout_code)
    target_fixture = None
    if payload.target_fixture_id is not None:
        target_fixture = services.ensure_placeable_fixture(services.get_fixture(layout, payload.target_fixture_id))
    product = services.create_product(
        layout,
        name=payload.name,
        sku=payload.sku,
        brand=payload.brand,
        color=payload.color,
        width=payload.width,
        depth=payload.depth,
        height=payload.height,
        x=payload.x,
        y=payload.y,
        z=payload.z,
        rotation_y=payload.rotation_y,
        target_fixture=target_fixture,
    )
    return {
        "detail": f"{product.sku} was added to the scene.",
        "product": services.serialize_product(product),
    }


@router.patch("/{layout_code}/products/bulk-size", response=ProductBulkSizeUpdateResponseSchema)
def update_product_sizes(request, layout_code: str, payload: ProductBulkSizeUpdateRequestSchema):
    layout = services.get_layout(layout_code)
    products, moved_products = services.update_product_dimensions_bulk(
        layout,
        product_ids=payload.product_ids,
        width=payload.width,
        depth=payload.depth,
        height=payload.height,
    )
    return {
        "detail": f"{len(products)} product sizes were updated.",
        "products": [services.serialize_product(item) for item in products],
        "moved_products": [services.serialize_product(item) for item in moved_products],
    }


@router.patch("/{layout_code}/products/{product_id}/placement", response=ProductMoveResponseSchema)
def move_product(request, layout_code: str, product_id: int, payload: ProductMoveRequestSchema):
    layout = services.get_layout(layout_code)
    product = services.get_product(layout, product_id)

    if payload.target_fixture_id is not None:
        fixture = services.ensure_placeable_fixture(services.get_fixture(layout, payload.target_fixture_id))
        services.snap_product_to_fixture(
            product,
            fixture,
            offset_x=payload.offset_x,
            offset_z=payload.offset_z,
            rotation_y=payload.rotation_y,
            save=False,
        )
        detail = f"{product.sku} was snapped onto {fixture.name}."
    else:
        if payload.x is None or payload.z is None:
            raise HttpError(422, "Either target_fixture_id or both x and z must be provided.")
        services.move_product_to_floor(
            product,
            x=payload.x,
            y=payload.y if payload.y is not None else 0.0,
            z=payload.z,
            rotation_y=payload.rotation_y,
            clear_fixture=payload.clear_fixture,
            save=False,
        )
        detail = f"{product.sku} was moved to a free-floor position."

    product.ai_sync_status = product.AISyncStatus.QUEUED
    product.save(update_fields=services.product_update_fields("ai_sync_status"))
    return {"detail": detail, "product": services.serialize_product(product)}


@router.patch("/{layout_code}/products/{product_id}/size", response=ProductSizeUpdateResponseSchema)
def update_product_size(request, layout_code: str, product_id: int, payload: SizeUpdateRequestSchema):
    layout = services.get_layout(layout_code)
    product = services.get_product(layout, product_id)
    product, moved_products = services.update_product_dimensions(
        product,
        width=payload.width,
        depth=payload.depth,
        height=payload.height,
    )
    return {
        "detail": f"{product.sku} size was updated.",
        "product": services.serialize_product(product),
        "moved_products": [services.serialize_product(item) for item in moved_products],
    }


@router.delete("/{layout_code}/products/{product_id}", response=DeleteResponseSchema)
def delete_product(request, layout_code: str, product_id: int):
    layout = services.get_layout(layout_code)
    product = services.get_product(layout, product_id)
    deleted_id = services.delete_product(product)
    return {"detail": f"Product {deleted_id} was deleted.", "deleted_id": deleted_id}


@router.post("/{layout_code}/zones/{zone_code}/rebalance", response=TaskKickoffSchema)
def kickoff_rebalance(request, layout_code: str, zone_code: str, payload: RebalanceRequestSchema):
    layout = services.get_layout(layout_code)
    zone = services.get_zone(layout, zone_code)
    task = rebalance_zone.delay(layout.id, zone.id, payload.simulate_seconds)
    return {
        "task_id": task.id,
        "detail": "The 3D rebalance task was queued. Poll /api/tasks/{task_id} to track progress.",
    }


@tasks_router.get("/{task_id}", response=TaskStatusSchema)
def task_status(request, task_id: str):
    task = AsyncResult(task_id)
    payload = {"task_id": task_id, "status": task.status, "meta": None, "result": None}
    if task.successful():
        payload["result"] = task.result if isinstance(task.result, dict) else {"detail": str(task.result)}
        return payload
    if task.failed():
        payload["meta"] = {"error": str(task.result)}
        return payload
    if task.info is not None:
        payload["meta"] = task.info if isinstance(task.info, dict) else {"detail": str(task.info)}
    return payload

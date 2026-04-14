import json
import math

from django.contrib.gis.db.models.functions import Distance
from django.db import transaction
from django.utils.text import slugify
from ninja.errors import HttpError

from store_layouts.models import Fixture
from store_layouts.models import Layout
from store_layouts.models import ProductPlacement
from store_layouts.models import Zone

PLACEABLE_FIXTURE_KINDS = (Fixture.Kind.SHELF, Fixture.Kind.COUNTER)


def geometry_to_dict(geometry):
    return json.loads(geometry.geojson)


def clamp(value: float, minimum: float, maximum: float) -> float:
    return max(minimum, min(value, maximum))


def get_layout(layout_code: str) -> Layout:
    try:
        return Layout.objects.get(code=layout_code)
    except Layout.DoesNotExist as exc:
        raise HttpError(404, f"Layout '{layout_code}' was not found.") from exc


def get_zone(layout: Layout, zone_code: str) -> Zone:
    try:
        return layout.zones.get(code=zone_code)
    except Zone.DoesNotExist as exc:
        raise HttpError(404, f"Zone '{zone_code}' was not found.") from exc


def get_product(layout: Layout, product_id: int) -> ProductPlacement:
    try:
        return layout.products.select_related("fixture").get(id=product_id)
    except ProductPlacement.DoesNotExist as exc:
        raise HttpError(404, f"Product id '{product_id}' was not found.") from exc


def get_fixture(layout: Layout, fixture_id: int) -> Fixture:
    try:
        return layout.fixtures.get(id=fixture_id)
    except Fixture.DoesNotExist as exc:
        raise HttpError(404, f"Fixture id '{fixture_id}' was not found.") from exc


def next_unique_slug(existing_values, base: str, fallback_prefix: str) -> str:
    normalized = slugify(base) or fallback_prefix
    candidate = normalized
    suffix = 2
    existing = set(existing_values)
    while candidate in existing:
        candidate = f"{normalized}-{suffix}"
        suffix += 1
    return candidate


def layout_center_position(layout: Layout, offset: float = 0.0) -> tuple[float, float]:
    return (
        clamp(layout.width / 2 + offset, 1, layout.width - 1),
        clamp(layout.depth / 2 + offset, 1, layout.depth - 1),
    )


def clamp_position_to_layout(
    layout: Layout,
    x: float,
    z: float,
    *,
    width: float = 0.0,
    depth: float = 0.0,
) -> tuple[float, float]:
    half_width = max(width / 2, 0.0)
    half_depth = max(depth / 2, 0.0)
    return (
        clamp(x, 1 + half_width, layout.width - 1 - half_width),
        clamp(z, 1 + half_depth, layout.depth - 1 - half_depth),
    )


def serialize_layout(layout: Layout) -> dict:
    return {
        "id": layout.id,
        "code": layout.code,
        "name": layout.name,
        "width": layout.width,
        "depth": layout.depth,
        "wall_height": layout.wall_height,
        "floor_color": layout.floor_color,
        "floorplan_image_url": layout.floorplan_image_url,
        "notes": layout.notes,
    }


def serialize_fixture(fixture: Fixture) -> dict:
    return {
        "id": fixture.id,
        "code": fixture.code,
        "name": fixture.name,
        "kind": fixture.kind,
        "status": fixture.status,
        "color": fixture.color,
        "placement_capacity": fixture.placement_capacity,
        "x": fixture.x,
        "y": fixture.y,
        "z": fixture.z,
        "width": fixture.width,
        "depth": fixture.depth,
        "height": fixture.height,
        "rotation_y": fixture.rotation_y,
        "floor_footprint": geometry_to_dict(fixture.floor_footprint),
    }


def serialize_zone(zone: Zone) -> dict:
    return {
        "id": zone.id,
        "code": zone.code,
        "name": zone.name,
        "purpose": zone.purpose,
        "color": zone.color,
        "min_height": zone.min_height,
        "max_height": zone.max_height,
        "floor_area": geometry_to_dict(zone.floor_area),
    }


def serialize_product(product: ProductPlacement) -> dict:
    return {
        "id": product.id,
        "sku": product.sku,
        "name": product.name,
        "brand": product.brand,
        "color": product.color,
        "ai_sync_status": product.ai_sync_status,
        "fixture_id": product.fixture_id,
        "x": product.x,
        "y": product.y,
        "z": product.z,
        "width": product.width,
        "depth": product.depth,
        "height": product.height,
        "rotation_y": product.rotation_y,
        "floor_position": geometry_to_dict(product.floor_position),
    }


def build_layout_scene(layout: Layout) -> dict:
    fixtures = layout.fixtures.order_by("name")
    zones = layout.zones.order_by("name")
    products = layout.products.select_related("fixture").order_by("name")
    return {
        "layout": serialize_layout(layout),
        "fixtures": [serialize_fixture(item) for item in fixtures],
        "zones": [serialize_zone(item) for item in zones],
        "products": [serialize_product(item) for item in products],
    }


def products_in_zone(layout: Layout, zone: Zone) -> list[dict]:
    products = (
        ProductPlacement.objects.filter(
            layout=layout,
            floor_position__within=zone.floor_area,
            y__gte=zone.min_height,
            y__lte=zone.max_height,
        )
        .select_related("fixture")
        .order_by("name")
    )
    return [serialize_product(item) for item in products]


def _distance_value(value) -> float:
    if hasattr(value, "m"):
        return float(value.m)
    if hasattr(value, "value"):
        return float(value.value)
    return float(value)


def placeable_fixture_queryset_for_layout(layout: Layout):
    return Fixture.objects.filter(layout=layout, kind__in=PLACEABLE_FIXTURE_KINDS)


def placeable_fixture_queryset_for_layout_id(layout_id: int):
    return Fixture.objects.filter(layout_id=layout_id, kind__in=PLACEABLE_FIXTURE_KINDS)


def ensure_placeable_fixture(fixture: Fixture) -> Fixture:
    if fixture.kind not in PLACEABLE_FIXTURE_KINDS:
        raise HttpError(422, f"Fixture '{fixture.name}' cannot hold products.")
    if fixture.placement_capacity < 1:
        raise HttpError(422, f"Fixture '{fixture.name}' has no placement slots.")
    return fixture


def nearest_fixture_for_product(layout: Layout, product: ProductPlacement) -> dict:
    nearest = (
        placeable_fixture_queryset_for_layout(layout)
        .annotate(distance=Distance("floor_footprint", product.floor_position))
        .order_by("distance")
        .first()
    )
    if nearest is None:
        raise HttpError(404, "No fixtures are available in this layout.")
    return {
        "product": serialize_product(product),
        "fixture": serialize_fixture(nearest),
        "distance": round(_distance_value(nearest.distance), 2),
    }


def fixture_update_fields(*extra_fields: str) -> list[str]:
    fields = ["x", "y", "z", "rotation_y", "floor_footprint", "updated_at"]
    for name in extra_fields:
        if name not in fields:
            fields.append(name)
    return fields


def product_update_fields(*extra_fields: str) -> list[str]:
    fields = ["x", "y", "z", "rotation_y", "fixture", "floor_position", "updated_at"]
    for name in extra_fields:
        if name not in fields:
            fields.append(name)
    return fields


def rotated_fixture_position(fixture: Fixture, offset_x: float, offset_z: float) -> tuple[float, float]:
    radians = math.radians(fixture.rotation_y)
    return (
        fixture.x + offset_x * math.cos(radians) + offset_z * math.sin(radians),
        fixture.z - offset_x * math.sin(radians) + offset_z * math.cos(radians),
    )


def fixture_side_mount_y(fixture: Fixture, product: ProductPlacement) -> float:
    return fixture.y + max((fixture.height - product.height) / 2, 0.0)


def fixture_product_rotation(fixture: Fixture) -> float:
    if fixture.width >= fixture.depth:
        return fixture.rotation_y
    return fixture.rotation_y + 90


def fixture_default_capacity(kind: str) -> int:
    defaults = {
        Fixture.Kind.SHELF: 12,
        Fixture.Kind.COUNTER: 8,
        Fixture.Kind.AISLE: 0,
        Fixture.Kind.WALL: 0,
    }
    return defaults.get(kind, 8)


def validate_placement_capacity(kind: str, placement_capacity: int | None) -> int:
    capacity = fixture_default_capacity(kind) if placement_capacity is None else int(placement_capacity)
    if capacity < 0:
        raise HttpError(422, "Placement capacity cannot be negative.")
    if kind in PLACEABLE_FIXTURE_KINDS and capacity < 1:
        raise HttpError(422, "Shelf and counter fixtures need at least one placement slot.")
    if capacity > 200:
        raise HttpError(422, "Placement capacity cannot exceed 200 in this demo.")
    return capacity


def validate_dimension(value: float, label: str) -> float:
    dimension = float(value)
    if not math.isfinite(dimension) or dimension <= 0:
        raise HttpError(422, f"{label} must be greater than 0.")
    if dimension > 500:
        raise HttpError(422, f"{label} cannot exceed 500 in this demo.")
    return dimension


def validate_dimensions(width: float, depth: float, height: float) -> tuple[float, float, float]:
    return (
        validate_dimension(width, "Width"),
        validate_dimension(depth, "Depth"),
        validate_dimension(height, "Height"),
    )


def fixture_slot_capacity(fixture: Fixture) -> int:
    return max(int(fixture.placement_capacity), 1)


def side_slot_position(length: float, product_length: float, slot_index: int, slots_per_side: int) -> float:
    slots_per_side = max(slots_per_side, 1)
    normalized_slot = min(max(slot_index, 0), slots_per_side - 1)
    usable_half = max(length / 2 - product_length / 2 - 0.25, 0.0)
    if slots_per_side == 1:
        return 0.0
    return -usable_half + normalized_slot * ((usable_half * 2) / (slots_per_side - 1))


def next_fixture_slot_index(fixture: Fixture, product: ProductPlacement) -> int:
    occupied_slots = occupied_fixture_slot_indices(fixture, product)
    for slot_index in range(fixture_slot_capacity(fixture)):
        if slot_index not in occupied_slots:
            return slot_index
    raise HttpError(422, f"Fixture '{fixture.name}' has no available placement slots.")


def fixture_local_offset(fixture: Fixture, x: float, z: float) -> tuple[float, float]:
    radians = math.radians(fixture.rotation_y)
    dx = x - fixture.x
    dz = z - fixture.z
    return (
        dx * math.cos(radians) - dz * math.sin(radians),
        dx * math.sin(radians) + dz * math.cos(radians),
    )


def slot_offset_candidates(fixture: Fixture, product: ProductPlacement) -> list[tuple[int, float, float]]:
    return [
        (slot_index, *fixture_slot_offset(fixture, product, slot_index))
        for slot_index in range(fixture_slot_capacity(fixture))
    ]


def nearest_slot_index_to_offset(
    fixture: Fixture,
    product: ProductPlacement,
    offset_x: float,
    offset_z: float,
) -> int:
    candidates = slot_offset_candidates(fixture, product)
    if not candidates:
        raise HttpError(422, f"Fixture '{fixture.name}' has no placement slots.")
    return min(
        candidates,
        key=lambda candidate: math.hypot(candidate[1] - offset_x, candidate[2] - offset_z),
    )[0]


def occupied_fixture_slot_indices(fixture: Fixture, product_to_exclude: ProductPlacement | None = None) -> set[int]:
    occupied_slots: set[int] = set()
    products = fixture.products.all()
    if product_to_exclude is not None and product_to_exclude.id is not None:
        products = products.exclude(id=product_to_exclude.id)
    for product in products:
        offset_x, offset_z = fixture_local_offset(fixture, product.x, product.z)
        occupied_slots.add(nearest_slot_index_to_offset(fixture, product, offset_x, offset_z))
    return occupied_slots


def nearest_available_fixture_slot_offset(
    fixture: Fixture,
    product: ProductPlacement,
    offset_x: float,
    offset_z: float,
) -> tuple[float, float]:
    occupied_slots = occupied_fixture_slot_indices(fixture, product)
    available_candidates = [
        candidate
        for candidate in slot_offset_candidates(fixture, product)
        if candidate[0] not in occupied_slots
    ]
    if not available_candidates:
        raise HttpError(422, f"Fixture '{fixture.name}' has no available placement slots.")
    _, next_offset_x, next_offset_z = min(
        available_candidates,
        key=lambda candidate: math.hypot(candidate[1] - offset_x, candidate[2] - offset_z),
    )
    return next_offset_x, next_offset_z


def assign_product_to_fixture_offset(
    product: ProductPlacement,
    fixture: Fixture,
    offset_x: float,
    offset_z: float,
    rotation_y: float | None = None,
) -> ProductPlacement:
    x, z = rotated_fixture_position(fixture, offset_x, offset_z)
    product.x, product.z = clamp_position_to_layout(
        fixture.layout,
        x,
        z,
        width=product.width,
        depth=product.depth,
    )
    product.y = fixture_side_mount_y(fixture, product)
    product.rotation_y = fixture_product_rotation(fixture) if rotation_y is None else rotation_y
    product.fixture = fixture
    return product


def move_product_to_floor(
    product: ProductPlacement,
    *,
    x: float,
    z: float,
    y: float = 0.0,
    rotation_y: float | None = None,
    clear_fixture: bool = True,
    save: bool = True,
) -> ProductPlacement:
    product.x = x
    product.y = y
    product.z = z
    if rotation_y is not None:
        product.rotation_y = rotation_y
    if clear_fixture:
        product.fixture = None
    if save:
        product.save(update_fields=product_update_fields())
    return product


def snap_product_to_fixture(
    product: ProductPlacement,
    fixture: Fixture,
    *,
    offset_x: float | None = None,
    offset_z: float | None = None,
    rotation_y: float | None = None,
    save: bool = True,
) -> ProductPlacement:
    ensure_placeable_fixture(fixture)
    if offset_x is None or offset_z is None:
        offset_x, offset_z = fixture_slot_offset(fixture, product, next_fixture_slot_index(fixture, product))
    else:
        offset_x, offset_z = nearest_available_fixture_slot_offset(fixture, product, offset_x, offset_z)

    assign_product_to_fixture_offset(product, fixture, offset_x, offset_z, rotation_y)
    if save:
        product.save(update_fields=product_update_fields())
    return product


def fixture_slot_offset(
    fixture: Fixture,
    product: ProductPlacement,
    slot_index: int,
) -> tuple[float, float]:
    capacity = fixture_slot_capacity(fixture)
    normalized_slot = slot_index % capacity
    side = -1 if normalized_slot % 2 == 0 else 1
    side_slot_index = normalized_slot // 2
    slots_on_side = (capacity + 1) // 2 if side == -1 else max(capacity // 2, 1)
    side_gap = 0.2

    if fixture.width >= fixture.depth:
        return (
            side_slot_position(fixture.width, product.width, side_slot_index, slots_on_side),
            side * (fixture.depth / 2 + product.depth / 2 + side_gap),
        )

    return (
        side * (fixture.width / 2 + product.depth / 2 + side_gap),
        side_slot_position(fixture.depth, product.width, side_slot_index, slots_on_side),
    )


def fixture_default_dimensions(kind: str) -> tuple[float, float, float]:
    defaults = {
        Fixture.Kind.SHELF: (14.0, 5.0, 7.0),
        Fixture.Kind.COUNTER: (18.0, 6.0, 5.0),
        Fixture.Kind.AISLE: (12.0, 22.0, 0.3),
        Fixture.Kind.WALL: (2.0, 18.0, 12.0),
    }
    return defaults.get(kind, (12.0, 5.0, 6.0))


def create_fixture(
    layout: Layout,
    *,
    name: str,
    kind: str,
    color: str,
    x: float | None = None,
    y: float = 0.0,
    z: float | None = None,
    width: float | None = None,
    depth: float | None = None,
    height: float | None = None,
    placement_capacity: int | None = None,
    rotation_y: float = 0.0,
) -> Fixture:
    if kind not in Fixture.Kind.values:
        raise HttpError(422, f"Unsupported fixture kind '{kind}'.")

    default_width, default_depth, default_height = fixture_default_dimensions(kind)
    width = width if width is not None else default_width
    depth = depth if depth is not None else default_depth
    height = height if height is not None else default_height
    placement_capacity = validate_placement_capacity(kind, placement_capacity)
    center_x, center_z = layout_center_position(layout, offset=layout.fixtures.count() * 2.0)
    x = center_x if x is None else x
    z = center_z if z is None else z
    x, z = clamp_position_to_layout(layout, x, z, width=width, depth=depth)

    fixture = Fixture.objects.create(
        layout=layout,
        code=next_unique_slug(layout.fixtures.values_list("code", flat=True), name, "fixture"),
        name=name,
        kind=kind,
        status=Fixture.Status.ACTIVE,
        color=color,
        x=x,
        y=y,
        z=z,
        width=width,
        depth=depth,
        height=height,
        placement_capacity=placement_capacity,
        rotation_y=rotation_y,
    )
    return fixture


def create_product(
    layout: Layout,
    *,
    name: str,
    sku: str | None,
    brand: str,
    color: str,
    width: float,
    depth: float,
    height: float,
    x: float | None = None,
    y: float = 0.0,
    z: float | None = None,
    rotation_y: float = 0.0,
    target_fixture: Fixture | None = None,
) -> ProductPlacement:
    product = ProductPlacement(
        layout=layout,
        sku=next_unique_slug(layout.products.values_list("sku", flat=True), sku or name, "sku"),
        name=name,
        brand=brand,
        color=color,
        width=width,
        depth=depth,
        height=height,
        rotation_y=rotation_y,
    )
    if target_fixture is not None:
        snap_product_to_fixture(product, target_fixture, save=False)
    else:
        center_x, center_z = layout_center_position(layout, offset=layout.products.count() * 1.2)
        x = center_x if x is None else x
        z = center_z if z is None else z
        x, z = clamp_position_to_layout(layout, x, z)
        move_product_to_floor(product, x=x, y=y, z=z, rotation_y=rotation_y, save=False)
    product.save()
    return product


def move_fixture(
    fixture: Fixture,
    *,
    x: float,
    z: float,
    y: float | None = None,
    rotation_y: float | None = None,
    move_attached_products: bool = True,
) -> tuple[Fixture, list[ProductPlacement]]:
    previous_x = fixture.x
    previous_y = fixture.y
    previous_z = fixture.z

    x, z = clamp_position_to_layout(
        fixture.layout,
        x,
        z,
        width=fixture.width,
        depth=fixture.depth,
    )
    fixture.x = x
    fixture.z = z
    if y is not None:
        fixture.y = y
    if rotation_y is not None:
        fixture.rotation_y = rotation_y
    fixture.save(update_fields=fixture_update_fields())

    moved_products: list[ProductPlacement] = []
    if move_attached_products:
        delta_x = fixture.x - previous_x
        delta_y = fixture.y - previous_y
        delta_z = fixture.z - previous_z
        attached_products = list(fixture.products.all().order_by("id"))
        for product in attached_products:
            product.x += delta_x
            product.y += delta_y
            product.z += delta_z
            if rotation_y is not None:
                product.rotation_y = rotation_y
            product.ai_sync_status = ProductPlacement.AISyncStatus.QUEUED
            product.save(update_fields=product_update_fields("ai_sync_status"))
            moved_products.append(product)
    return fixture, moved_products


def reflow_fixture_products(fixture: Fixture) -> list[ProductPlacement]:
    moved_products: list[ProductPlacement] = []
    for slot_index, product in enumerate(fixture.products.all().order_by("id")):
        offset_x, offset_z = fixture_slot_offset(fixture, product, slot_index)
        assign_product_to_fixture_offset(product, fixture, offset_x, offset_z)
        product.ai_sync_status = ProductPlacement.AISyncStatus.QUEUED
        product.save(update_fields=product_update_fields("ai_sync_status"))
        moved_products.append(product)
    return moved_products


def update_fixture_capacity(
    fixture: Fixture,
    placement_capacity: int,
) -> tuple[Fixture, list[ProductPlacement]]:
    placement_capacity = validate_placement_capacity(fixture.kind, placement_capacity)
    attached_count = fixture.products.count()
    if placement_capacity < attached_count:
        raise HttpError(
            422,
            f"Fixture '{fixture.name}' already has {attached_count} products. Capacity cannot be lower than that.",
        )
    fixture.placement_capacity = placement_capacity
    fixture.save(update_fields=fixture_update_fields("placement_capacity"))
    return fixture, reflow_fixture_products(fixture)


def update_fixture_dimensions(
    fixture: Fixture,
    *,
    width: float,
    depth: float,
    height: float,
) -> tuple[Fixture, list[ProductPlacement]]:
    width, depth, height = validate_dimensions(width, depth, height)
    fixture.width = width
    fixture.depth = depth
    fixture.height = height
    fixture.x, fixture.z = clamp_position_to_layout(
        fixture.layout,
        fixture.x,
        fixture.z,
        width=fixture.width,
        depth=fixture.depth,
    )
    fixture.save(update_fields=fixture_update_fields("width", "depth", "height"))
    return fixture, reflow_fixture_products(fixture)


def update_product_dimensions(
    product: ProductPlacement,
    *,
    width: float,
    depth: float,
    height: float,
) -> tuple[ProductPlacement, list[ProductPlacement]]:
    width, depth, height = validate_dimensions(width, depth, height)
    product.width = width
    product.depth = depth
    product.height = height
    product.ai_sync_status = ProductPlacement.AISyncStatus.QUEUED

    if product.fixture_id is None:
        product.x, product.z = clamp_position_to_layout(
            product.layout,
            product.x,
            product.z,
            width=product.width,
            depth=product.depth,
        )
        product.save(update_fields=product_update_fields("width", "depth", "height", "ai_sync_status"))
        return product, []

    fixture = ensure_placeable_fixture(product.fixture)
    product.save(update_fields=product_update_fields("width", "depth", "height", "ai_sync_status"))
    moved_products = reflow_fixture_products(fixture)
    updated_product = next((item for item in moved_products if item.id == product.id), product)
    return updated_product, moved_products


def validate_bulk_ids(ids: list[int], label: str) -> list[int]:
    unique_ids = list(dict.fromkeys(ids))
    if not unique_ids:
        raise HttpError(422, f"At least one {label} id must be provided.")
    if len(unique_ids) > 100:
        raise HttpError(422, f"Cannot update more than 100 {label}s at once in this demo.")
    return unique_ids


def update_fixture_capacity_bulk(
    layout: Layout,
    *,
    fixture_ids: list[int],
    placement_capacity: int,
) -> tuple[list[Fixture], list[ProductPlacement]]:
    fixture_ids = validate_bulk_ids(fixture_ids, "fixture")
    fixtures = list(layout.fixtures.filter(id__in=fixture_ids).order_by("id"))
    found_ids = {fixture.id for fixture in fixtures}
    missing_ids = [fixture_id for fixture_id in fixture_ids if fixture_id not in found_ids]
    if missing_ids:
        raise HttpError(404, f"Fixture ids were not found: {', '.join(str(item) for item in missing_ids)}.")

    moved_products_by_id: dict[int, ProductPlacement] = {}
    with transaction.atomic():
        for fixture in fixtures:
            fixture, moved_products = update_fixture_capacity(fixture, placement_capacity)
            moved_products_by_id.update({product.id: product for product in moved_products})
    return fixtures, list(moved_products_by_id.values())


def update_fixture_dimensions_bulk(
    layout: Layout,
    *,
    fixture_ids: list[int],
    width: float,
    depth: float,
    height: float,
) -> tuple[list[Fixture], list[ProductPlacement]]:
    fixture_ids = validate_bulk_ids(fixture_ids, "fixture")
    width, depth, height = validate_dimensions(width, depth, height)
    fixtures = list(layout.fixtures.filter(id__in=fixture_ids).order_by("id"))
    found_ids = {fixture.id for fixture in fixtures}
    missing_ids = [fixture_id for fixture_id in fixture_ids if fixture_id not in found_ids]
    if missing_ids:
        raise HttpError(404, f"Fixture ids were not found: {', '.join(str(item) for item in missing_ids)}.")

    moved_products_by_id: dict[int, ProductPlacement] = {}
    with transaction.atomic():
        for fixture in fixtures:
            fixture, moved_products = update_fixture_dimensions(
                fixture,
                width=width,
                depth=depth,
                height=height,
            )
            moved_products_by_id.update({product.id: product for product in moved_products})
    return fixtures, list(moved_products_by_id.values())


def update_product_dimensions_bulk(
    layout: Layout,
    *,
    product_ids: list[int],
    width: float,
    depth: float,
    height: float,
) -> tuple[list[ProductPlacement], list[ProductPlacement]]:
    product_ids = validate_bulk_ids(product_ids, "product")
    width, depth, height = validate_dimensions(width, depth, height)
    products = list(layout.products.select_related("fixture").filter(id__in=product_ids).order_by("id"))
    found_ids = {product.id for product in products}
    missing_ids = [product_id for product_id in product_ids if product_id not in found_ids]
    if missing_ids:
        raise HttpError(404, f"Product ids were not found: {', '.join(str(item) for item in missing_ids)}.")

    updated_products_by_id: dict[int, ProductPlacement] = {}
    moved_products_by_id: dict[int, ProductPlacement] = {}
    with transaction.atomic():
        for product in products:
            updated_product, moved_products = update_product_dimensions(
                product,
                width=width,
                depth=depth,
                height=height,
            )
            updated_products_by_id[updated_product.id] = updated_product
            moved_products_by_id.update({item.id: item for item in moved_products})
    ordered_products = [updated_products_by_id.get(product.id, product) for product in products]
    return ordered_products, list(moved_products_by_id.values())


def delete_product(product: ProductPlacement) -> int:
    deleted_id = product.id
    product.delete()
    return deleted_id


def delete_fixture(fixture: Fixture) -> tuple[int, list[int]]:
    released_product_ids: list[int] = []
    attached_products = list(fixture.products.all().order_by("id"))
    for product in attached_products:
        move_product_to_floor(product, x=product.x, y=0.0, z=product.z, clear_fixture=True, save=False)
        product.ai_sync_status = ProductPlacement.AISyncStatus.QUEUED
        product.save(update_fields=product_update_fields("ai_sync_status"))
        released_product_ids.append(product.id)

    deleted_id = fixture.id
    fixture.delete()
    return deleted_id, released_product_ids

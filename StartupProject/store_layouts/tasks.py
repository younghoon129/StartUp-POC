import time

from celery import shared_task

from store_layouts.models import ProductPlacement
from store_layouts.models import Zone
from store_layouts.services import fixture_slot_offset
from store_layouts.services import placeable_fixture_queryset_for_layout_id
from store_layouts.services import product_update_fields
from store_layouts.services import snap_product_to_fixture


@shared_task(bind=True)
def rebalance_zone(
    self,
    layout_id: int,
    zone_id: int,
    simulate_seconds: float = 0.4,
):
    zone = Zone.objects.select_related("layout").get(id=zone_id, layout_id=layout_id)
    products = list(
        ProductPlacement.objects.filter(
            layout_id=layout_id,
            floor_position__within=zone.floor_area,
            y__gte=zone.min_height,
            y__lte=zone.max_height,
        )
        .select_related("fixture")
        .order_by("id")
    )
    candidate_fixtures = list(placeable_fixture_queryset_for_layout_id(layout_id).order_by("name"))
    total = len(products)

    if total == 0:
        return {
            "layout_id": layout_id,
            "zone_code": zone.code,
            "updated_count": 0,
            "message": "No products were inside the selected 3D zone.",
        }
    if not candidate_fixtures:
        return {
            "layout_id": layout_id,
            "zone_code": zone.code,
            "updated_count": 0,
            "message": "No placeable fixtures are available for automatic placement.",
        }

    updated_product_ids: list[int] = []
    slot_counts = {fixture.id: 0 for fixture in candidate_fixtures}

    for current, product in enumerate(products, start=1):
        fixture = candidate_fixtures[(current - 1) % len(candidate_fixtures)]
        slot_index = slot_counts[fixture.id]
        slot_counts[fixture.id] += 1
        offset_x, offset_z = fixture_slot_offset(fixture, product, slot_index)

        snap_product_to_fixture(product, fixture, offset_x=offset_x, offset_z=offset_z, save=False)
        product.ai_sync_status = ProductPlacement.AISyncStatus.SYNCED
        product.save(update_fields=product_update_fields("ai_sync_status"))

        updated_product_ids.append(product.id)
        self.update_state(
            state="PROGRESS",
            meta={
                "current": current,
                "total": total,
                "last_sku": product.sku,
                "detail": "Auto-arranging products onto 3D fixtures and simulating AI sync.",
            },
        )
        time.sleep(max(simulate_seconds, 0.0))

    return {
        "layout_id": layout_id,
        "zone_code": zone.code,
        "updated_count": total,
        "updated_product_ids": updated_product_ids,
        "message": "3D rebalance finished. Products were snapped onto available fixtures and marked as synced.",
    }

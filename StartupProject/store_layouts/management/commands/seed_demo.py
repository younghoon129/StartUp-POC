from django.contrib.gis.geos import Polygon
from django.core.management.base import BaseCommand

from store_layouts.models import Fixture
from store_layouts.models import Layout
from store_layouts.models import ProductPlacement
from store_layouts.models import Zone
from store_layouts.services import fixture_default_capacity
from store_layouts.services import fixture_slot_offset
from store_layouts.services import snap_product_to_fixture


def u(pixel: float) -> float:
    """Convert nike.png pixels to demo world units."""
    return round(pixel / 10, 2)


def rect_from_pixels(left: float, top: float, right: float, bottom: float):
    return {
        "x": u((left + right) / 2),
        "z": u((top + bottom) / 2),
        "width": u(right - left),
        "depth": u(bottom - top),
    }


def make_floor_area(points: list[tuple[float, float]]) -> Polygon:
    ring = [(u(x), u(y)) for x, y in points]
    if ring[0] != ring[-1]:
        ring.append(ring[0])
    return Polygon(ring, srid=3857)


class Command(BaseCommand):
    help = "Seed a 3D scene that matches nike.png."

    def handle(self, *args, **options):
        layout, _ = Layout.objects.update_or_create(
            code="gangnam-popup-3d",
            defaults={
                "name": "Nike Floorplan 3D Demo Store",
                "width": 192,
                "depth": 108,
                "wall_height": 14,
                "floor_color": "#FFFFFF",
                "floorplan_image_url": "/floorplans/nike.png",
                "notes": (
                    "3D map rebuilt directly from nike.png. Coordinates use a 10px = 1 unit scale, "
                    "so the full 1920x1080 drawing maps to a 192 x 108 Three.js floor."
                ),
            },
        )

        layout.products.all().delete()
        layout.fixtures.all().delete()
        layout.zones.all().delete()

        zone_specs = [
            {
                "code": "event-zone",
                "name": "Main Sales Floor",
                "purpose": Zone.Purpose.EVENT,
                "color": "#F97316",
                "min_height": 0.0,
                "max_height": 9.0,
                "floor_area": make_floor_area([(450, 300), (1425, 300), (1425, 735), (450, 735)]),
            },
            {
                "code": "back-of-house-zone",
                "name": "Back of House / Staff Rooms",
                "purpose": Zone.Purpose.STORAGE,
                "color": "#38BDF8",
                "min_height": 0.0,
                "max_height": 8.0,
                "floor_area": make_floor_area([(205, 470), (585, 470), (585, 955), (205, 955)]),
            },
            {
                "code": "fitting-room-zone",
                "name": "Fitting Room Zone",
                "purpose": Zone.Purpose.PICKUP,
                "color": "#22C55E",
                "min_height": 0.0,
                "max_height": 8.0,
                "floor_area": make_floor_area([(1070, 650), (1465, 650), (1465, 770), (1070, 770)]),
            },
            {
                "code": "stair-display-zone",
                "name": "Right Stair / Display Zone",
                "purpose": Zone.Purpose.STORAGE,
                "color": "#A78BFA",
                "min_height": 0.0,
                "max_height": 9.0,
                "floor_area": make_floor_area([(1540, 55), (1728, 55), (1728, 955), (1540, 955)]),
            },
        ]
        for spec in zone_specs:
            Zone.objects.create(layout=layout, **spec)

        fixture_specs = [
            {
                "code": "main-north-wall",
                "name": "Main North Wall",
                "kind": Fixture.Kind.WALL,
                "color": "#111827",
                **rect_from_pixels(445, 78, 1475, 88),
                "height": 12.0,
            },
            {
                "code": "main-west-wall",
                "name": "Main West Wall",
                "kind": Fixture.Kind.WALL,
                "color": "#111827",
                **rect_from_pixels(445, 78, 455, 760),
                "height": 12.0,
            },
            {
                "code": "main-east-wall",
                "name": "Main East Wall",
                "kind": Fixture.Kind.WALL,
                "color": "#111827",
                **rect_from_pixels(1465, 78, 1475, 760),
                "height": 12.0,
            },
            {
                "code": "sales-south-edge",
                "name": "Sales South Edge",
                "kind": Fixture.Kind.WALL,
                "color": "#475569",
                **rect_from_pixels(445, 748, 1475, 760),
                "height": 4.0,
            },
            {
                "code": "left-service-block",
                "name": "Left Service Block",
                "kind": Fixture.Kind.WALL,
                "color": "#334155",
                **rect_from_pixels(205, 480, 585, 955),
                "height": 5.0,
            },
            {
                "code": "employee-lounge",
                "name": "Employee Lounge",
                "kind": Fixture.Kind.WALL,
                "color": "#475569",
                **rect_from_pixels(220, 470, 360, 570),
                "height": 4.0,
            },
            {
                "code": "office-support-rooms",
                "name": "Office and Support Rooms",
                "kind": Fixture.Kind.WALL,
                "color": "#475569",
                **rect_from_pixels(365, 540, 575, 920),
                "height": 4.0,
            },
            {
                "code": "fitting-room-block",
                "name": "Fitting Room Block",
                "kind": Fixture.Kind.WALL,
                "color": "#334155",
                **rect_from_pixels(1070, 645, 1465, 770),
                "height": 5.0,
            },
            {
                "code": "right-stair-block",
                "name": "Right Stair Block",
                "kind": Fixture.Kind.AISLE,
                "color": "#94A3B8",
                **rect_from_pixels(1540, 55, 1728, 955),
                "height": 0.4,
            },
            {
                "code": "right-glass-line",
                "name": "Right Storefront Glass",
                "kind": Fixture.Kind.WALL,
                "color": "#F87171",
                **rect_from_pixels(1718, 135, 1726, 950),
                "height": 9.0,
            },
            {
                "code": "north-display-row-a",
                "name": "North Display Row A",
                "kind": Fixture.Kind.SHELF,
                "color": "#38BDF8",
                **rect_from_pixels(500, 105, 695, 225),
                "height": 5.0,
            },
            {
                "code": "north-display-row-b",
                "name": "North Display Row B",
                "kind": Fixture.Kind.SHELF,
                "color": "#60A5FA",
                **rect_from_pixels(760, 105, 990, 225),
                "height": 5.0,
            },
            {
                "code": "north-display-row-c",
                "name": "North Display Row C",
                "kind": Fixture.Kind.SHELF,
                "color": "#7DD3FC",
                **rect_from_pixels(1065, 105, 1320, 225),
                "height": 5.0,
            },
            {
                "code": "west-wall-shelf",
                "name": "West Wall Shelf",
                "kind": Fixture.Kind.SHELF,
                "color": "#38BDF8",
                **rect_from_pixels(460, 305, 530, 625),
                "height": 6.0,
            },
            {
                "code": "east-wall-shelf",
                "name": "East Wall Shelf",
                "kind": Fixture.Kind.SHELF,
                "color": "#38BDF8",
                **rect_from_pixels(1390, 300, 1460, 640),
                "height": 6.0,
            },
            {
                "code": "cash-wrap-counter",
                "name": "Cash Wrap Counter",
                "kind": Fixture.Kind.COUNTER,
                "color": "#34D399",
                **rect_from_pixels(570, 585, 925, 635),
                "height": 5.0,
            },
            {
                "code": "center-floor-fixture-a",
                "name": "Center Floor Fixture A",
                "kind": Fixture.Kind.SHELF,
                "color": "#FB7185",
                **rect_from_pixels(905, 425, 960, 480),
                "height": 4.0,
            },
            {
                "code": "center-floor-fixture-b",
                "name": "Center Floor Fixture B",
                "kind": Fixture.Kind.SHELF,
                "color": "#FB7185",
                **rect_from_pixels(1040, 425, 1095, 480),
                "height": 4.0,
            },
            {
                "code": "center-floor-fixture-c",
                "name": "Center Floor Fixture C",
                "kind": Fixture.Kind.SHELF,
                "color": "#FB7185",
                **rect_from_pixels(1205, 410, 1260, 465),
                "height": 4.0,
            },
            {
                "code": "fitting-room-bench",
                "name": "Fitting Room Bench",
                "kind": Fixture.Kind.SHELF,
                "color": "#A78BFA",
                **rect_from_pixels(1110, 675, 1340, 715),
                "height": 3.0,
            },
            {
                "code": "stair-landing-north",
                "name": "Stair Landing North",
                "kind": Fixture.Kind.AISLE,
                "color": "#64748B",
                **rect_from_pixels(1555, 320, 1710, 370),
                "height": 0.45,
            },
            {
                "code": "stair-landing-mid",
                "name": "Stair Landing Middle",
                "kind": Fixture.Kind.AISLE,
                "color": "#64748B",
                **rect_from_pixels(1555, 520, 1710, 575),
                "height": 0.45,
            },
            {
                "code": "stair-landing-south",
                "name": "Stair Landing South",
                "kind": Fixture.Kind.AISLE,
                "color": "#64748B",
                **rect_from_pixels(1555, 735, 1710, 790),
                "height": 0.45,
            },
        ]

        fixtures: dict[str, Fixture] = {}
        for spec in fixture_specs:
            placement_capacity = spec.pop("placement_capacity", fixture_default_capacity(spec["kind"]))
            fixture = Fixture.objects.create(
                layout=layout,
                status=Fixture.Status.ACTIVE,
                placement_capacity=placement_capacity,
                y=0.0,
                rotation_y=0.0,
                **spec,
            )
            fixtures[fixture.code] = fixture

        product_specs = [
            ("RUN-101", "Runner Prism", "Orbit", "#F8FAFC", "north-display-row-a", 0),
            ("RUN-102", "Runner Volt", "Orbit", "#FDE68A", "north-display-row-a", 1),
            ("TRL-201", "Trail Shift Carbon", "Pacer", "#BFDBFE", "north-display-row-b", 0),
            ("CTY-301", "City Flow Mono", "Metro", "#FCA5A5", "cash-wrap-counter", 0),
            ("SPR-401", "Sprint One Nova", "Orbit", "#C4B5FD", "fitting-room-bench", 0),
            ("BAS-501", "Baseline Court", "Nike", "#FDA4AF", "center-floor-fixture-a", 0),
            ("AIR-777", "Air Display Sample", "Nike", "#93C5FD", "east-wall-shelf", 0),
        ]
        for sku, name, brand, color, fixture_code, slot_index in product_specs:
            fixture = fixtures[fixture_code]
            product = ProductPlacement(
                layout=layout,
                sku=sku,
                name=name,
                brand=brand,
                color=color,
                width=1.5,
                depth=1.0,
                height=0.7,
            )
            offset_x, offset_z = fixture_slot_offset(fixture, product, slot_index)
            snap_product_to_fixture(product, fixture, offset_x=offset_x, offset_z=offset_z, save=False)
            product.ai_sync_status = ProductPlacement.AISyncStatus.SYNCED
            product.save()

        self.stdout.write(self.style.SUCCESS("nike.png based 3D demo data is ready."))

from django.contrib.gis.db import models as gis_models
from django.contrib.gis.geos import Point
from django.contrib.gis.geos import Polygon
from django.db import models


def build_floor_rectangle(x: float, z: float, width: float, depth: float) -> Polygon:
    half_width = width / 2
    half_depth = depth / 2
    return Polygon(
        (
            (x - half_width, z - half_depth),
            (x + half_width, z - half_depth),
            (x + half_width, z + half_depth),
            (x - half_width, z + half_depth),
            (x - half_width, z - half_depth),
        ),
        srid=3857,
    )


class TimestampedModel(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class Layout(TimestampedModel):
    code = models.SlugField(unique=True)
    name = models.CharField(max_length=100)
    width = models.PositiveIntegerField(default=120)
    depth = models.PositiveIntegerField(default=80)
    wall_height = models.PositiveIntegerField(default=18)
    floor_color = models.CharField(max_length=20, default="#0B1220")
    floorplan_image_url = models.CharField(max_length=255, blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ("name",)

    def __str__(self) -> str:
        return self.name


class Fixture(TimestampedModel):
    class Kind(models.TextChoices):
        SHELF = "shelf", "Shelf"
        WALL = "wall", "Wall"
        AISLE = "aisle", "Aisle"
        COUNTER = "counter", "Counter"

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        MOVING = "moving", "Moving"

    layout = models.ForeignKey(Layout, on_delete=models.CASCADE, related_name="fixtures")
    code = models.SlugField()
    name = models.CharField(max_length=100)
    kind = models.CharField(max_length=30, choices=Kind.choices)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)
    color = models.CharField(max_length=20, default="#7DD3FC")
    placement_capacity = models.PositiveIntegerField(default=12)
    x = models.FloatField(default=0.0)
    y = models.FloatField(default=0.0)
    z = models.FloatField(default=0.0)
    width = models.FloatField(default=8.0)
    depth = models.FloatField(default=4.0)
    height = models.FloatField(default=8.0)
    rotation_y = models.FloatField(default=0.0)
    floor_footprint = gis_models.PolygonField(srid=3857, editable=False)

    class Meta:
        ordering = ("name",)
        constraints = [
            models.UniqueConstraint(fields=("layout", "code"), name="unique_fixture_code_per_layout"),
        ]

    def __str__(self) -> str:
        return self.name

    def save(self, *args, **kwargs):
        self.floor_footprint = build_floor_rectangle(self.x, self.z, self.width, self.depth)
        update_fields = kwargs.get("update_fields")
        if update_fields is not None:
            kwargs["update_fields"] = set(update_fields) | {"floor_footprint"}
        super().save(*args, **kwargs)


class Zone(TimestampedModel):
    class Purpose(models.TextChoices):
        EVENT = "event", "Event"
        PICKUP = "pickup", "Pickup"
        STORAGE = "storage", "Storage"

    layout = models.ForeignKey(Layout, on_delete=models.CASCADE, related_name="zones")
    code = models.SlugField()
    name = models.CharField(max_length=100)
    purpose = models.CharField(max_length=20, choices=Purpose.choices)
    color = models.CharField(max_length=20, default="#FF8A3D")
    min_height = models.FloatField(default=0.0)
    max_height = models.FloatField(default=12.0)
    floor_area = gis_models.PolygonField(srid=3857)

    class Meta:
        ordering = ("name",)
        constraints = [
            models.UniqueConstraint(fields=("layout", "code"), name="unique_zone_code_per_layout"),
        ]

    def __str__(self) -> str:
        return self.name


class ProductPlacement(TimestampedModel):
    class AISyncStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        QUEUED = "queued", "Queued"
        SYNCED = "synced", "Synced"

    layout = models.ForeignKey(Layout, on_delete=models.CASCADE, related_name="products")
    fixture = models.ForeignKey(
        Fixture,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="products",
    )
    sku = models.CharField(max_length=50)
    name = models.CharField(max_length=120)
    brand = models.CharField(max_length=100)
    color = models.CharField(max_length=20, default="#F8FAFC")
    ai_sync_status = models.CharField(
        max_length=20,
        choices=AISyncStatus.choices,
        default=AISyncStatus.PENDING,
    )
    x = models.FloatField(default=0.0)
    y = models.FloatField(default=0.0)
    z = models.FloatField(default=0.0)
    width = models.FloatField(default=1.4)
    depth = models.FloatField(default=1.0)
    height = models.FloatField(default=0.7)
    rotation_y = models.FloatField(default=0.0)
    floor_position = gis_models.PointField(srid=3857, editable=False)

    class Meta:
        ordering = ("name",)
        constraints = [
            models.UniqueConstraint(fields=("layout", "sku"), name="unique_product_sku_per_layout"),
        ]

    def __str__(self) -> str:
        return f"{self.sku} - {self.name}"

    def save(self, *args, **kwargs):
        self.floor_position = Point(self.x, self.z, srid=3857)
        update_fields = kwargs.get("update_fields")
        if update_fields is not None:
            kwargs["update_fields"] = set(update_fields) | {"floor_position"}
        super().save(*args, **kwargs)
